import { errorMessage } from '@/lib/error-message';
import { useWorkbench } from '@/store/workbench';
import type { BackendServices } from '@/services/backend';
import { useBackendServices } from '@/services/context';
import { useState, useEffect, useRef, type Dispatch, type SetStateAction } from 'react';

import type { ProjectAgentRun } from '@origamix/shared';

export const projectHistoryPageSize = 20;
type Update<T> = Dispatch<SetStateAction<T>>;
type SyncOptions = {
  projectId: string;
  conversationId: string | null;
  active: boolean;
  runs: ProjectAgentRun[];
  setRuns: Update<ProjectAgentRun[]>;
  setFailure: Update<string | undefined>;
  setConversations: Update<
    Awaited<ReturnType<BackendServices['projectAgentService']['listConversations']>>
  >;
};

// Polls need a newer checkpoint. An action can refresh receipt data at the same timestamp.
const mergeProjectRun = (
  current: ProjectAgentRun[],
  run: ProjectAgentRun,
  source: 'action' | 'poll',
) => {
  const index = current.findIndex(
    (item) =>
      item.runId === run.runId &&
      item.projectId === run.projectId &&
      item.conversationId === run.conversationId,
  );
  const previous = current[index];
  if (!previous || previous === run || previous.updatedAt > run.updatedAt) return current;
  if (source === 'poll' && previous.updatedAt === run.updatedAt) return current;
  const updated = current.slice();
  updated[index] = run;
  return updated;
};

export const useProjectRunSync = ({
  projectId,
  conversationId,
  active,
  runs,
  setRuns,
  setFailure,
  setConversations,
}: SyncOptions) => {
  const { projectTaskUpdates } = useWorkbench();
  const { projectAgentService } = useBackendServices();
  const [pollAttempt, setPollAttempt] = useState(0);
  useEffect(
    () =>
      projectTaskUpdates.subscribe(({ run }) => {
        if (run?.projectId !== projectId || run.conversationId !== conversationId) return;
        setRuns((current) => mergeProjectRun(current, run, 'action'));
      }),
    [projectId, conversationId, setRuns, projectTaskUpdates],
  );

  const activeRunId = runs.find((run) => run.status === 'running')?.runId;

  useEffect(() => {
    if (!activeRunId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const run = await projectAgentService.getRun(projectId, activeRunId, controller.signal);
        if (controller.signal.aborted) return;
        setFailure(undefined);
        setRuns((current) => mergeProjectRun(current, run, 'poll'));
        if (run.status !== 'running') {
          setConversations((current) =>
            current.map((item) =>
              item.id === run.conversationId ? { ...item, updatedAt: run.updatedAt } : item,
            ),
          );
          return;
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        setFailure(errorMessage(error, '无法读取项目运行状态'));
      }
      timer = setTimeout(() => void poll(), 1500);
    };
    void poll();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    projectId,
    activeRunId,
    pollAttempt,
    setRuns,
    setFailure,
    setConversations,
    projectAgentService,
  ]);

  // Refresh only loaded receipts on tab return. A poll or resume may have superseded the response.
  const latestRuns = useRef(runs);

  useEffect(() => {
    latestRuns.current = runs;
  }, [runs]);

  const wasActive = useRef(active);

  useEffect(() => {
    const returning = active && !wasActive.current;
    wasActive.current = active;
    if (!returning || !conversationId) return;
    const controller = new AbortController();
    const refresh = async () => {
      const ids = latestRuns.current
        .filter(
          (run) =>
            run.status !== 'running' &&
            run.steps.some(
              ({ receipt }) =>
                receipt?.pageRunId &&
                (run.status !== 'completed' ||
                  (receipt.workingHash && receipt.saveState !== 'saved')),
            ),
        )
        .map((run) => run.runId);
      for (let i = 0; i < ids.length; i += projectHistoryPageSize) {
        const items = await projectAgentService.getConversation(
          projectId,
          conversationId,
          { runIds: ids.slice(i, i + projectHistoryPageSize) },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        const byId = new Map(items.map((item) => [item.runId, item]));
        setRuns((current) =>
          current.map((run) => {
            const item = byId.get(run.runId);
            return run.status !== 'running' && item && item.updatedAt >= run.updatedAt ? item : run;
          }),
        );
      }
    };
    void refresh().catch(() => undefined);
    return () => controller.abort();
  }, [active, projectId, conversationId, setRuns, projectAgentService]);

  return () => setPollAttempt((value) => value + 1);
};
