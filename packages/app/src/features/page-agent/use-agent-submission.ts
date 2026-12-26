import { useWorkbench } from '@/store/workbench';
import { useBackendServices } from '@/services/context';
import type { AgentBaseline } from './use-agent-changes';
import { type CreateAgentRunRequest, type RuntimeRepairEvidence } from '@origamix/shared';
import { useCallback } from 'react';

import { isMutationRejected } from '@/services/request';

import { isRunActive } from './agent-chat-state';
import { nanoid } from 'nanoid';

import type { useConversationMessages } from './use-conversation-messages';
import type { usePageAgentActivity } from './use-page-agent-activity';
import type { AgentChatAction } from './agent-chat-state';

interface SubmissionOptions extends Pick<
  ReturnType<typeof useConversationMessages>,
  'readMessages' | 'retainMessages'
> {
  projectId: string;
  pageId: string;
  pageKey: string;
  canSend: boolean;
  setBaseline: (value: AgentBaseline | null) => void;
  sendingRef: React.RefObject<boolean>;
  selectionRef: React.RefObject<string | null | undefined>;
  authorityRequestRef: React.RefObject<number>;
  captureSession: () => () => boolean;
  loadAuthority: () => Promise<void>;
  refreshPageActivity: ReturnType<typeof usePageAgentActivity>['refresh'];
  acceptRun: ReturnType<typeof usePageAgentActivity>['acceptRun'];
  setConversationId: (id: string) => void;
  setHistoryReady: (key: string | null) => void;
  dispatch: React.Dispatch<AgentChatAction>;
}

export const useAgentSubmission = ({
  projectId,
  pageId,
  pageKey,
  canSend,
  setBaseline,
  sendingRef,
  selectionRef,
  authorityRequestRef,
  captureSession,
  loadAuthority,
  refreshPageActivity,
  acceptRun,
  readMessages,
  retainMessages,
  setConversationId,
  setHistoryReady,
  dispatch,
}: SubmissionOptions) => {
  const { usePendingOperations, useWorkbenchStore } = useWorkbench();
  const { schemaService, createAgentRun } = useBackendServices();
  const submit = useCallback(
    async (
      submission: {
        text: string;
        retryOfRunId?: string;
        repair?: { evidence: RuntimeRepairEvidence; workingVersion: number };
        clarification?: CreateAgentRunRequest['clarification'];
      },
      retryInput?: CreateAgentRunRequest,
    ): Promise<void> => {
      const content = submission.text.trim();
      const isRepair =
        Boolean(submission.repair) ||
        (retryInput?.content.blocks.some((block) => block.type === 'runtime_repair') ?? false);
      const operations = usePendingOperations.getState();
      if (
        !content ||
        sendingRef.current ||
        operations.agents[pageKey]?.inFlight ||
        operations.agentPreparations[pageKey]
      )
        throw new Error('请求仍在处理中，请稍后重试');
      if (!retryInput && !canSend) throw new Error('请等待页面运行状态确认后再发送');
      if (!retryInput && operations.agents[pageKey])
        throw new Error('上次发送结果待确认，请先重试');
      const preparationId = retryInput ? null : nanoid();
      if (preparationId && !operations.reserveAgent(pageKey, preparationId))
        throw new Error('请求仍在处理中，请稍后重试');
      sendingRef.current = true;
      dispatch({ type: 'submission.started' });
      authorityRequestRef.current += 1;
      const submissionAuthorityRequest = authorityRequestRef.current;
      setHistoryReady(null);
      const isSessionCurrent = captureSession();
      const intendedConversation = selectionRef.current;
      let input: CreateAgentRunRequest | undefined;
      let accepted = false;
      try {
        let before: Awaited<ReturnType<typeof schemaService.workingState>> | undefined;
        let baseWorkingVersion = retryInput?.baseWorkingVersion;
        if (baseWorkingVersion === undefined) {
          const working = await schemaService.workingState(projectId, pageId);
          before = working;
          baseWorkingVersion = working.workingVersion;
          if (
            submission.repair &&
            (working.workingVersion !== submission.repair.workingVersion ||
              working.workingHash !== submission.repair.evidence.workingHash)
          )
            throw new Error('预览已过期，请刷新后重现故障。');
        }
        const latest = usePendingOperations.getState().agents[pageKey];
        if (latest?.inFlight || (!retryInput && latest))
          throw new Error('请求仍在处理中，请稍后重试');
        input = retryInput ?? {
          version: '1',
          projectId,
          pageId,
          ...(intendedConversation ? { conversationId: intendedConversation } : {}),
          clientRequestId: nanoid(),
          baseWorkingVersion,
          content: {
            version: '1',
            blocks: [
              { type: 'text', text: content },
              ...(submission.repair ? [submission.repair.evidence] : []),
            ],
          },
          ...(submission.clarification ? { clarification: submission.clarification } : {}),
          ...(submission.retryOfRunId ? { retryOfRunId: submission.retryOfRunId } : {}),
        };
        operations.setAgent(pageKey, { input, inFlight: true });
        if (preparationId) operations.finishAgentPreparation(pageKey, preparationId);
        const created = await createAgentRun(input);
        accepted = true;
        operations.finishAgent(pageKey, input.clientRequestId, true);
        if (!isSessionCurrent()) return;
        useWorkbenchStore
          .getState()
          .settleConversationDraft(
            pageId,
            input.conversationId ?? null,
            created.conversationId,
            !isRepair && !input.clarification && !input.retryOfRunId ? content : undefined,
          );
        setBaseline(
          before
            ? { runId: created.runId, version: before.workingVersion, schema: before.schema }
            : null,
        );
        selectionRef.current = created.conversationId;
        setConversationId(created.conversationId);
        acceptRun({ ...created.run, conversationId: created.conversationId });
        const replayEvents = isRunActive(created.status);
        // The create response includes the Run snapshot, so subscribe before
        // loading message history or making another backend state request.
        const { run } = created;
        if (replayEvents) dispatch({ type: 'run.queued', run });
        const isSubmissionCurrent = () =>
          isSessionCurrent() && authorityRequestRef.current === submissionAuthorityRequest;
        const history = await readMessages(created.conversationId, isSubmissionCurrent);
        // A terminal SSE event may have started a newer backend state reload while
        // this initial reconciliation was in flight. Never let this older
        // snapshot overwrite the persisted final assistant message.
        if (!isSubmissionCurrent()) return;
        const reconciled = retainMessages(history);
        setHistoryReady(pageKey);
        dispatch({
          type: 'history.loaded',
          messages: replayEvents
            ? reconciled.filter(
                (message) => message.runId !== created.runId || message.role !== 'assistant',
              )
            : reconciled,
          run,
          preserveStream: replayEvents,
        });
      } catch (error) {
        const rejected = !input || isMutationRejected(error);
        if (input && !accepted) operations.finishAgent(pageKey, input.clientRequestId, rejected);
        if (isSessionCurrent() && authorityRequestRef.current === submissionAuthorityRequest) {
          setHistoryReady(null);
          dispatch({
            type: 'history.failed',
            message: accepted
              ? '请求已提交，正在恢复对话状态。'
              : error instanceof Error
                ? error.message
                : '发送失败，请重试。',
          });
          if (accepted || (isRepair && rejected)) void loadAuthority();
          if (rejected) void refreshPageActivity(true);
        }
        if (accepted) return;
        throw error;
      } finally {
        if (preparationId) operations.finishAgentPreparation(pageKey, preparationId);
        sendingRef.current = false;
      }
    },
    [
      usePendingOperations,
      sendingRef,
      pageKey,
      canSend,
      dispatch,
      authorityRequestRef,
      setHistoryReady,
      captureSession,
      selectionRef,
      schemaService,
      projectId,
      pageId,
      createAgentRun,
      useWorkbenchStore,
      setBaseline,
      setConversationId,
      acceptRun,
      readMessages,
      retainMessages,
      loadAuthority,
      refreshPageActivity,
    ],
  );

  return submit;
};
