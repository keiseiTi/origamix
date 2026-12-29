import { useWorkbench } from '@/store/workbench';
import { projectTabId } from '@/store/workspace';
import { useBackendServices } from '@/services/context';
import { useEffect, useState } from 'react';
import { toast } from '@/lib/workbench-toast';
import { nanoid } from 'nanoid';
import { type ProjectAgentResume, type ProjectAgentDecision } from '@origamix/shared';

import { type ProjectRunAction } from '@/store/pending-operations';
import { ApiRequestError, isMutationRejected } from '@/services/request';

import { observeProjectRunAction, sendProjectRunAction } from '@/hooks/project-run-action';
import type { useProjectHistory } from './use-project-history';

export const useProjectSubmission = (
  projectId: string,
  active: boolean,
  history: ReturnType<typeof useProjectHistory>,
) => {
  const workbench = useWorkbench();
  const { useModelStatus, usePendingOperations, useWorkbenchStore } = workbench;
  const { projectAgentService } = useBackendServices();
  const {
    runs,
    acceptStart,
    conversationId,
    loading,
    historyReady,
    activeRun,
    requestInFlightRef,
    setFailure,
    unresolved,
  } = history;
  const hasModelApiKey = useModelStatus((state) => state.hasModelApiKey);
  const configurationRequired = hasModelApiKey === false;
  const pendingAction = usePendingOperations((state) => state.projectRunActions[projectId]);

  const draftId = projectTabId(projectId);
  const input = useWorkbenchStore(
    (state) => state.conversationDrafts[draftId]?.[conversationId ?? ''] ?? '',
  );
  const [sending, setSending] = useState(false);
  const setInput = (text: string) =>
    useWorkbenchStore.getState().setConversationDraft(draftId, conversationId, text);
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
    // Retries must reuse the original review decision even if the project now has pages.
    const project = workbench.useWorkspaceStore
      .getState()
      .projects.find((item) => item.id === projectId);
    const needsPlanReview = project?.pages.length === 0;
    const body = previous ?? {
      projectId,
      clientRequestId: nanoid(),
      ...(needsPlanReview ? { reviewPlan: true } : {}),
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
      useWorkbenchStore
        .getState()
        .settleConversationDraft(
          draftId,
          body.conversationId ?? null,
          run.conversationId,
          body.message,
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
    void observeProjectRunAction(workbench, projectAgentService, pendingAction, controller.signal)
      .then((run) => {
        if (run && !controller.signal.aborted) setFailure(undefined);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [active, historyReady, pendingAction, projectAgentService, setFailure, workbench]);

  const runAction = async (action: ProjectRunAction, retry = false) => {
    if (requestInFlightRef.current || activeRun || loading || !historyReady || unresolved) return;
    const controller = new AbortController();
    requestInFlightRef.current = controller;
    setSending(true);
    setFailure(undefined);
    try {
      // Both tabs receive the result through the same projectTaskUpdates subscription.
      await sendProjectRunAction(workbench, projectAgentService, action, retry, controller.signal);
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
    selection: Pick<
      ProjectAgentResume,
      'pageId' | 'optionId' | 'message' | 'newPage' | 'skipStepId'
    > = {},
  ) => {
    const previous = runs.find((item) => item.runId === runId);
    if (!previous || pendingAction) return;
    const expectedPageRunId =
      previous.status === 'awaiting_clarification'
        ? undefined
        : previous.steps.find((step) => step.status !== 'completed' && step.status !== 'skipped')
            ?.receipt?.pageRunId;
    await runAction({
      kind: 'resume',
      before: previous.updatedAt,
      inFlight: false,
      input: {
        projectId,
        runId,
        submissionId: nanoid(),
        expectedPageRunId,
        expectedUpdatedAt: previous.updatedAt,
        ...selection,
      },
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
    sending,
    configurationRequired,
    submit,
    selectConversation: (id: string | null) => {
      if (pendingAction) return;
      return history.selectConversation(id);
    },
    conversationActionsDisabled:
      !historyReady || loading || sending || Boolean(activeRun || unresolved || pendingAction),
    pendingAction: Boolean(pendingAction),
    retryAction:
      pendingAction && !pendingAction.inFlight ? () => runAction(pendingAction, true) : undefined,

    retrySubmit: unresolved ? () => submit(unresolved.message, true) : undefined,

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
