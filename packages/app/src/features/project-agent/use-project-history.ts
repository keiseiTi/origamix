import { projectTaskUpdates } from '@/hooks/project-page-task';
import { useEffect, useRef, useState } from 'react';
import type { ProjectAgentRun } from '@origamix/shared';
import { usePendingOperations } from '@/store/pending-operations';
import { ApiRequestError, subscribeBackendStatus } from '@/services/request';
import { projectAgentService } from '@/services/project-agent';

type ConversationList = Awaited<ReturnType<typeof projectAgentService.listConversations>>;

const pageSize = 20;
const readPage = (
  projectId: string,
  conversationId: string,
  signal: AbortSignal,
  before?: Pick<ProjectAgentRun, 'createdAt' | 'runId'>,
) =>
  projectAgentService.getConversation(
    projectId,
    conversationId,
    { limit: pageSize + 1, before, includeRunning: !before },
    signal,
  );

const pageWindow = (items: ProjectAgentRun[]) => {
  const recent = items.slice(-pageSize);
  const first = recent[0];
  const before =
    items.length > pageSize && first
      ? { createdAt: first.createdAt, runId: first.runId }
      : undefined;
  return { recent, before };
};

export const useProjectHistory = (projectId: string, active: boolean) => {
  const [before, setBefore] = useState<Pick<ProjectAgentRun, 'createdAt' | 'runId'>>();
  const [cursor, setCursor] = useState<Pick<ConversationList[number], 'updatedAt' | 'id'>>();
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailure, setMoreFailure] = useState<string>();
  const moreRequest = useRef<AbortController | null>(null);

  useEffect(() => () => moreRequest.current?.abort(), [projectId]);

  const acceptPage = (items: ProjectAgentRun[]) => {
    const { recent, before } = pageWindow(items);
    setBefore(before);
    const running = items.slice(0, -pageSize).filter((item) => item.status === 'running');
    setRuns([...running, ...recent]);
  };

  const acceptSummaries = (items: ConversationList, append: boolean) => {
    const page = items.slice(0, pageSize);
    const last = page.at(-1);
    setCursor(
      items.length > pageSize && last ? { id: last.id, updatedAt: last.updatedAt } : undefined,
    );
    setConversations((current) => {
      if (!append) return page;
      const ids = new Set(current.map((item) => item.id));
      return [...current, ...page.filter((item) => !ids.has(item.id))];
    });
  };

  const selectionKey = `origamix:project-chat:${projectId}`;
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<ConversationList>([]);
  const [runs, setRuns] = useState<ProjectAgentRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmedScope, setConfirmedScope] = useState<string>();
  const historyReady = confirmedScope === projectId;
  const [failure, setFailure] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [pollAttempt, setPollAttempt] = useState(0);
  const requestInFlightRef = useRef<AbortController | null>(null);
  const restoreRef = useRef<AbortController | null>(null);
  const unresolved = usePendingOperations((state) => state.projectAgents[projectId]?.input);
  const activeRun = runs.find((run) => run.status === 'running');

  useEffect(() => {
    const controller = new AbortController();
    restoreRef.current = controller;
    const restore = async () => {
      const pending = usePendingOperations.getState().projectAgents[projectId]?.input;
      const retained = pending
        ? await projectAgentService.findStartedRun(pending, controller.signal)
        : undefined;
      const items = await projectAgentService.listConversations(
        projectId,
        pageSize + 1,
        controller.signal,
      );
      let selectedId: string | null = null;
      try {
        selectedId = sessionStorage.getItem(selectionKey);
      } catch {
        // The latest conversation is the fallback when window storage is unavailable.
      }
      const preferredId = pending?.conversationId ?? selectedId;

      let selected = retained?.conversationId ?? preferredId ?? items[0]?.id;
      let restored: ProjectAgentRun[] = [];
      if (selected) {
        try {
          restored = await readPage(projectId, selected, controller.signal);
        } catch (error) {
          if (retained || !(error instanceof ApiRequestError) || error.status !== 404) throw error;
          selected = items[0]?.id;
          if (selected) restored = await readPage(projectId, selected, controller.signal);
        }
      }
      controller.signal.throwIfAborted();
      acceptSummaries(items, false);
      setConversationId(selected ?? null);
      acceptPage(restored);
      setConfirmedScope(projectId);
      if (pending && retained)
        usePendingOperations
          .getState()
          .finishProjectAgent(projectId, pending.clientRequestId, true);
      else if (pending) setFailure('上一条消息的提交结果尚未确认，可以重试原消息。');
    };
    void restore()
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setFailure(error instanceof Error ? error.message : '无法恢复项目对话');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [projectId, selectionKey, attempt]);

  useEffect(
    () =>
      subscribeBackendStatus((status) => {
        requestInFlightRef.current?.abort();
        restoreRef.current?.abort();
        setConfirmedScope(undefined);
        if (status === 'ready') {
          setLoading(true);
          setFailure(undefined);
          setAttempt((value) => value + 1);
        } else {
          setLoading(false);
          setFailure('后端暂不可用，请重新加载确认项目运行状态');
        }
      }),
    [],
  );

  useEffect(() => {
    if (!conversationId || !historyReady) return;
    try {
      sessionStorage.setItem(selectionKey, conversationId);
    } catch {
      // Run records and history remain available on the server.
    }
  }, [conversationId, historyReady, selectionKey]);

  useEffect(() => () => requestInFlightRef.current?.abort(), [projectId]);

  useEffect(
    () =>
      projectTaskUpdates.subscribe(({ run }) => {
        if (run?.projectId !== projectId || run.conversationId !== conversationId) return;
        setRuns((current) =>
          current.map((item) =>
            item.runId === run.runId && item.updatedAt <= run.updatedAt ? run : item,
          ),
        );
      }),
    [projectId, conversationId],
  );

  const activeRunId = activeRun?.runId;

  useEffect(() => {
    if (!activeRunId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const run = await projectAgentService.getRun(projectId, activeRunId, controller.signal);
        if (controller.signal.aborted) return;
        setFailure(undefined);
        setRuns((current) =>
          current.map((item) =>
            item.runId === run.runId && item.updatedAt < run.updatedAt ? run : item,
          ),
        );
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
        setFailure(error instanceof Error ? error.message : '无法读取项目运行状态');
      }
      timer = setTimeout(() => void poll(), 1500);
    };
    void poll();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [projectId, activeRunId, pollAttempt]);

  const selectConversation = async (id: string | null) => {
    if (requestInFlightRef.current || activeRun || loading || !historyReady || unresolved) return;
    setFailure(undefined);
    if (id === null) {
      setConversationId(null);
      setRuns([]);
      setBefore(undefined);
      return;
    }
    const controller = new AbortController();
    requestInFlightRef.current = controller;
    setLoading(true);
    try {
      const items = await readPage(projectId, id, controller.signal);
      controller.signal.throwIfAborted();
      setConversationId(id);
      acceptPage(items);
    } catch (error) {
      if (!controller.signal.aborted)
        setFailure(error instanceof Error ? error.message : '无法加载该项目对话');
    } finally {
      if (requestInFlightRef.current === controller) requestInFlightRef.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const loadMore = async () => {
    if (!cursor || moreRequest.current) return;
    const controller = new AbortController();
    moreRequest.current = controller;
    setLoadingMore(true);
    setMoreFailure(undefined);
    try {
      const items = await projectAgentService.listConversations(
        projectId,
        pageSize + 1,
        controller.signal,
        cursor,
      );
      if (!controller.signal.aborted) acceptSummaries(items, true);
    } catch (error) {
      if (!controller.signal.aborted)
        setMoreFailure(error instanceof Error ? error.message : '无法加载更多对话');
    } finally {
      moreRequest.current = null;
      if (!controller.signal.aborted) setLoadingMore(false);
    }
  };

  const loadEarlier = async () => {
    if (!before || !conversationId || requestInFlightRef.current || loading) return;
    const controller = new AbortController();
    requestInFlightRef.current = controller;
    setLoading(true);
    setFailure(undefined);
    try {
      const items = await readPage(projectId, conversationId, controller.signal, before);
      controller.signal.throwIfAborted();
      const { recent: older, before: next } = pageWindow(items);
      setBefore(next);
      setRuns((current) =>
        [...new Map([...older, ...current].map((run) => [run.runId, run])).values()].sort(
          (a, b) => {
            if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
            return a.runId === b.runId ? 0 : a.runId < b.runId ? -1 : 1;
          },
        ),
      );
    } catch (error) {
      if (!controller.signal.aborted)
        setFailure(error instanceof Error ? error.message : '无法加载更早的对话');
    } finally {
      if (requestInFlightRef.current === controller) requestInFlightRef.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  };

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
      for (let i = 0; i < ids.length; i += pageSize) {
        const items = await projectAgentService.getConversation(
          projectId,
          conversationId,
          { runIds: ids.slice(i, i + pageSize) },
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
  }, [active, projectId, conversationId]);

  const acceptStart = (run: ProjectAgentRun, message: string) => {
    setConversationId(run.conversationId);
    if (run.conversationId === conversationId) {
      setRuns((current) =>
        current.some(({ runId }) => runId === run.runId)
          ? current.map((item) => (item.runId === run.runId ? run : item))
          : [...current, run],
      );
    } else {
      acceptPage([run]);
    }
    setConversations((current) => [
      {
        id: run.conversationId,
        title: current.find(({ id }) => id === run.conversationId)?.title ?? message,
        updatedAt: run.updatedAt,
      },
      ...current.filter(({ id }) => id !== run.conversationId),
    ]);
  };

  return {
    acceptStart,
    historyReady,
    retryLoad: () => {
      setConfirmedScope(undefined);
      setLoading(true);
      setFailure(undefined);
      setAttempt((value) => value + 1);
    },

    retryStatus: () => setPollAttempt((value) => value + 1),
    runs,
    setRuns,
    conversationId,
    conversations,
    loading,
    activeRun,
    selectConversation,
    loadEarlier: before ? loadEarlier : undefined,
    loadMore: cursor ? loadMore : undefined,
    loadingMore,
    moreFailure,
    requestInFlightRef,
    failure,
    setFailure,
    unresolved,
  };
};
