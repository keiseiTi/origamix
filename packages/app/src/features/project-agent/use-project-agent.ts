import { useEffect, useState } from 'react';
import { toast } from '@/lib/workbench-toast';
import { nanoid } from 'nanoid';
import { type ProjectAgentResume, type ProjectAgentDecision } from '@origamix/shared';
import { usePreferencesStore } from '@/store/preferences';
import { usePendingOperations, type ProjectRunAction } from '@/store/pending-operations';
import { ApiRequestError, isMutationRejected } from '@/services/request';
import { projectAgentService } from '@/services/project-agent';
import { observeProjectRunAction, sendProjectRunAction } from '@/hooks/project-run-action';
import { useProjectHistory } from './use-project-history';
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
    historyReady,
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
  const pendingAction = usePendingOperations((state) => state.projectRunActions[projectId]);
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
      operations.projectRunActions[projectId] ||
      !historyReady ||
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
      let run = previous
        ? await projectAgentService.findStartedRun(body, controller.signal)
        : undefined;
      controller.signal.throwIfAborted();
      if (!run) {
        startAttempted = true;
        run = await projectAgentService.start(body, controller.signal);
      }
      controller.signal.throwIfAborted();
      finish(true);
      const sourceKey = body.conversationId ?? 'new';
      setDrafts((current) =>
        current[sourceKey]?.trim() === body.message ? { ...current, [sourceKey]: '' } : current,
      );
      acceptStart(run, body.message);
    } catch (error) {
      if (controller.signal.aborted) return;
      finish(
        startAttempted &&
          isMutationRejected(error) &&
          !(error instanceof ApiRequestError && error.status === 409),
      );
      setFailure(error instanceof Error ? error.message : '项目助手请求失败，请重试');
    } finally {
      if (requestInFlightRef.current === controller) {
        requestInFlightRef.current = null;
        setSending(false);
      }
    }
  };

  useEffect(() => {
    if (!active || !historyReady || !pendingAction || pendingAction.inFlight) return;
    const controller = new AbortController();
    void observeProjectRunAction(pendingAction, controller.signal)
      .then((run) => {
        if (run && !controller.signal.aborted) setFailure(undefined);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [active, historyReady, pendingAction, setFailure]);

  const runAction = async (action: ProjectRunAction, retry = false) => {
    if (requestInFlightRef.current || activeRun || loading || !historyReady || unresolved) return;
    const controller = new AbortController();
    requestInFlightRef.current = controller;
    setSending(true);
    setFailure(undefined);
    try {
      const revised = await sendProjectRunAction(action, retry, controller.signal);
      controller.signal.throwIfAborted();
      setRuns((current) =>
        current.map((item) =>
          item.runId === revised.runId && item.updatedAt <= revised.updatedAt ? revised : item,
        ),
      );
    } catch (error) {
      if (!controller.signal.aborted)
        setFailure(error instanceof Error ? error.message : '无法提交项目操作');
    } finally {
      if (requestInFlightRef.current === controller) {
        requestInFlightRef.current = null;
        setSending(false);
      }
    }
  };

  const resume = async (
    runId: string,
    selection: Pick<ProjectAgentResume, 'pageId' | 'optionId' | 'message' | 'newPage'> = {},
  ) => {
    const previous = runs.find((item) => item.runId === runId);
    if (!previous || pendingAction) return;
    const expectedPageRunId =
      previous.status === 'awaiting_clarification'
        ? undefined
        : previous.steps.find((step) => step.status !== 'completed')?.receipt?.pageRunId;
    await runAction({
      kind: 'resume',
      before: previous.updatedAt,
      inFlight: false,
      input: { projectId, runId, submissionId: nanoid(), expectedPageRunId, ...selection },
    });
  };

  const decide = async (
    runId: string,
    operationId: string,
    decision: ProjectAgentDecision['decision'],
  ) => {
    const previous = runs.find((item) => item.runId === runId);
    if (!previous || pendingAction) return;
    await runAction({
      kind: 'decide',
      before: previous.updatedAt,
      inFlight: false,
      input: { projectId, runId, operationId, decision },
    });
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
    historyReady,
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
      if (pendingAction) return;
      return selectHistory(id);
    },
    conversationActionsDisabled:
      !historyReady || loading || sending || Boolean(activeRun || unresolved || pendingAction),
    pendingAction: Boolean(pendingAction),
    retryAction:
      pendingAction && !pendingAction.inFlight ? () => runAction(pendingAction, true) : undefined,
    retryLoad,
    retrySubmit: unresolved ? () => submit(unresolved.message, true) : undefined,
    retryStatus,
    cancel: async () => {
      if (!activeRun) return;
      try {
        await projectAgentService.cancel(projectId, activeRun.runId);
      } catch (error) {
        toast.add({
          title: error instanceof Error ? error.message : '无法停止项目助手',
          type: 'error',
        });
      }
    },
  };
};
