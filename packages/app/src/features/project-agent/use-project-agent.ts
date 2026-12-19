import { useRef, useState } from 'react';
import { toast } from '@/lib/workbench-toast';
import { nanoid } from 'nanoid';
import {
  isProjectAgentRun,
  type ProjectAgentResume,
  type ProjectAgentDecision,
} from '@origamix/shared';
import { usePreferencesStore } from '@/store/preferences';
import { usePendingOperations } from '@/store/pending-operations';
import { ApiRequestError, request } from '@/services/request';
import { useProjectHistory, readPendingRun, endpoint } from './use-project-history';
import { useProjectPages } from './use-project-pages';

export const useProjectAgent = (projectId: string, active: boolean) => {
  const hasModelApiKey = usePreferencesStore((state) => state.hasModelApiKey);
  const configurationRequired = hasModelApiKey === false;
  const {
    runs,
    setRuns,
    acceptStart,
    retryLoad,
    retryStatus,
    conversationId,
    conversations,
    loading,
    activeRun,
    selectConversation: selectHistory,
    loadEarlier,
    loadMore,
    loadingMore,
    moreFailure,
    requestInFlightRef,
    failure,
    setFailure,
    unresolved,
  } = useProjectHistory(projectId, active);
  const refreshPages = useProjectPages(projectId, runs);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const key = conversationId ?? 'new';
  const input = drafts[key] ?? '';
  const setInput = (text: string) => {
    setDrafts((current) => ({ ...current, [key]: text }));
  };

  const submit = async (message = input.trim(), retryPending = false) => {
    const operations = usePendingOperations.getState();
    const pending = operations.projectAgents[projectId];
    if (
      !message ||
      message.length > 4000 ||
      requestInFlightRef.current ||
      pending?.inFlight ||
      configurationRequired ||
      loading ||
      activeRun
    )
      return;
    const previous = pending?.input;
    if (
      previous &&
      !retryPending &&
      (previous.message !== message || previous.conversationId !== (conversationId ?? undefined))
    ) {
      setFailure('上一条消息的提交结果尚未确认，请先重试原消息。');
      return;
    }
    const body = previous ?? {
      projectId,
      clientRequestId: nanoid(),
      conversationId: conversationId ?? undefined,
      message,
    };
    operations.setProjectAgent({ input: body, inFlight: true });
    const controller = new AbortController();
    const finish = (confirmed: boolean) =>
      operations.finishProjectAgent(projectId, body.clientRequestId, confirmed);
    controller.signal.addEventListener('abort', () => finish(false), { once: true });
    requestInFlightRef.current = controller;
    setSending(true);
    setFailure(undefined);
    let startAttempted = false;
    try {
      let run = previous ? await readPendingRun(body, controller.signal) : undefined;
      controller.signal.throwIfAborted();
      if (!run) {
        startAttempted = true;
        run = await request(`${endpoint}/runs/start`, body, isProjectAgentRun, controller.signal);
      }
      controller.signal.throwIfAborted();
      finish(true);
      setInput('');
      acceptStart(run, message);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (
        startAttempted &&
        error instanceof ApiRequestError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 408 &&
        error.status !== 409
      )
        finish(true);
      else finish(false);
      setFailure(error instanceof Error ? error.message : '项目助手请求失败，请重试');
    } finally {
      if (requestInFlightRef.current === controller) {
        requestInFlightRef.current = null;
        if (!controller.signal.aborted) setSending(false);
      }
    }
  };

  const resumeIdentity = useRef<ProjectAgentResume | null>(null);
  const resume = async (
    runId: string,
    selection: Pick<ProjectAgentResume, 'pageId' | 'optionId' | 'message' | 'newPage'> = {},
  ) => {
    if (requestInFlightRef.current || activeRun || loading) return;
    const previous = runs.find((item) => item.runId === runId);
    const expectedPageRunId =
      previous?.status === 'awaiting_clarification'
        ? undefined
        : previous?.steps.find((step) => step.status !== 'completed')?.receipt?.pageRunId;
    const old = resumeIdentity.current;
    const body =
      old &&
      old.runId === runId &&
      old.expectedPageRunId === expectedPageRunId &&
      old.pageId === selection.pageId &&
      old.optionId === selection.optionId &&
      old.message === selection.message &&
      old.newPage?.name === selection.newPage?.name &&
      old.newPage?.slug === selection.newPage?.slug
        ? old
        : { projectId, runId, submissionId: nanoid(), expectedPageRunId, ...selection };
    resumeIdentity.current = body;
    const controller = new AbortController();
    requestInFlightRef.current = controller;
    setSending(true);
    setFailure(undefined);
    try {
      const revised = await request(
        `${endpoint}/runs/resume`,
        body,
        isProjectAgentRun,
        controller.signal,
      );
      controller.signal.throwIfAborted();
      setRuns((current) => current.map((item) => (item.runId === runId ? revised : item)));
      resumeIdentity.current = null;
    } catch (error) {
      if (!controller.signal.aborted)
        setFailure(error instanceof Error ? error.message : '无法继续项目任务');
    } finally {
      if (requestInFlightRef.current === controller) requestInFlightRef.current = null;
      if (!controller.signal.aborted) setSending(false);
    }
  };

  const decide = async (
    runId: string,
    operationId: string,
    decision: ProjectAgentDecision['decision'],
  ) => {
    if (requestInFlightRef.current || activeRun || loading) return;
    const controller = new AbortController();
    requestInFlightRef.current = controller;
    setSending(true);
    setFailure(undefined);
    try {
      const revised = await request(
        `${endpoint}/runs/decide`,
        { projectId, runId, operationId, decision },
        isProjectAgentRun,
        controller.signal,
      );
      controller.signal.throwIfAborted();
      setRuns((current) => current.map((item) => (item.runId === runId ? revised : item)));
    } catch (error) {
      if (!controller.signal.aborted)
        setFailure(error instanceof Error ? error.message : '无法提交删除确认');
    } finally {
      if (requestInFlightRef.current === controller) requestInFlightRef.current = null;
      if (!controller.signal.aborted) setSending(false);
    }
  };

  return {
    input,
    setInput,
    resume,
    decide,
    refreshPages,
    runs,
    activeRun,
    loading,
    sending,
    failure,
    configurationRequired,
    submit,
    conversationId,
    conversations,
    loadEarlier,
    loadMore,
    loadingMore,
    moreFailure,
    selectConversation: (id: string | null) => {
      if (id === null && !requestInFlightRef.current && !activeRun && !loading && !unresolved)
        setDrafts((current) => ({ ...current, new: '' }));
      return selectHistory(id);
    },
    conversationActionsDisabled: loading || sending || Boolean(activeRun || unresolved),
    retryLoad,
    retrySubmit: unresolved ? () => submit(unresolved.message, true) : undefined,
    retryStatus,
    cancel: async () => {
      if (!activeRun) return;
      try {
        await request(
          `${endpoint}/runs/cancel`,
          { projectId, runId: activeRun.runId },
          isProjectAgentRun,
        );
      } catch (error) {
        toast.add({
          title: error instanceof Error ? error.message : '无法停止项目助手',
          type: 'error',
        });
      }
    },
  };
};
