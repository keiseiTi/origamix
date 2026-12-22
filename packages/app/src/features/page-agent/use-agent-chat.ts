import { pageTaskUpdates, useTaskNavigation } from '@/hooks/project-page-task';
import { useAgentChanges, type AgentBaseline, type AgentChanges } from './use-agent-changes';
import {
  isAgentCommitRetryBlocked,
  type AgentRun,
  type RuntimeRepairEvidence,
} from '@origamix/shared';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { cancelAgentRun, getAgentRun, listConversations } from '@/services/agent';
import { pageOperationKey, usePendingOperations } from '@/store/pending-operations';
import { subscribeBackendStatus } from '@/services/request';
import { projectAgentService } from '@/services/project-agent';
import { observeProjectRunAction, sendProjectRunAction } from '@/hooks/project-run-action';
import { schemaService } from '@/services/schema';
import {
  agentChatReducer,
  initialAgentChatState,
  isRunActive,
  messageText,
} from './agent-chat-state';
import { nanoid } from 'nanoid';
import { useConversationMessages } from './use-conversation-messages';
import { usePageAgentActivity } from './use-page-agent-activity';
import { useAgentEvents } from './use-agent-events';
import { useAgentSubmission } from './use-agent-submission';

export type AgentChatSession = {
  state: ReturnType<typeof agentChatReducer>;
  changes?: AgentChanges;
  activity: 'unknown' | 'idle' | 'running';
  pendingSubmission: boolean;
  canSend: boolean;
  hasRetryableRun: boolean;
  updatedConversationId?: string;
  committedWorkingVersion: number | null;
  hasOlderMessages: boolean;
  loadingOlderMessages: boolean;
  loadOlderMessages: () => Promise<void>;
  conversationId: string | null;
  selectConversation: (id: string | null) => boolean;
  clarificationExpired: boolean;
  send: (text: string) => Promise<void>;
  selectClarification: (elementId: string) => Promise<void>;
  cancel: () => Promise<void>;
  retry: () => Promise<void>;
  refresh: () => Promise<void>;
};

export const useAgentChat = (
  projectId: string,
  pageId: string,
  { active = true, workingVersion }: { active?: boolean; workingVersion?: number } = {},
): AgentChatSession & {
  repair: (evidence: RuntimeRepairEvidence, workingVersion: number) => Promise<void>;
} => {
  const [state, dispatch] = useReducer(agentChatReducer, initialAgentChatState);
  const sessionToken = useRef<symbol | null>(null);
  const sendingRef = useRef(false);
  const authorityRequestRef = useRef(0);
  const pageKey = pageOperationKey(projectId, pageId);
  const pending = usePendingOperations((value) => value.agents[pageKey]);
  const preparing = usePendingOperations((value) => value.agentPreparations[pageKey]);
  const pageActivity = usePageAgentActivity(projectId, pageId, active);
  const { refresh: refreshPageActivity, acceptRun } = pageActivity;
  const [historyReady, setHistoryReady] = useState<string | null>(null);
  // Undefined selects the latest conversation. Null is an explicit empty conversation.
  const selectionRef = useRef<string | null | undefined>(undefined);
  const [conversationId, setConversationId] = useState<string | null>(null);
  // A page tab owns its Hook instance. This token also expires callbacks from
  // an earlier effect lifecycle, including a StrictMode cleanup and setup.
  const captureSession = useCallback(() => {
    const token = sessionToken.current;
    return () => token !== null && sessionToken.current === token;
  }, []);

  const {
    readMessages,
    retainMessages,
    clearMessages,
    loadOlderMessages,
    hasOlderMessages,
    loadingOlderMessages,
  } = useConversationMessages(projectId, pageId, captureSession, dispatch);

  const loadAuthority = useCallback(async (): Promise<void> => {
    const isSessionCurrent = captureSession();
    if (!isSessionCurrent()) return;
    const request = ++authorityRequestRef.current;
    const isAuthorityCurrent = () => isSessionCurrent() && authorityRequestRef.current === request;
    dispatch({ type: 'connection.changed', connection: 'recovering' });
    try {
      let selected = selectionRef.current;
      if (selected === undefined) {
        const listed = await listConversations(projectId, pageId);
        if (!isAuthorityCurrent()) return;
        selected = listed.conversations[0]?.conversationId ?? null;
      }
      if (!selected) {
        selectionRef.current = null;
        setConversationId(null);
        setHistoryReady(pageKey);
        dispatch({ type: 'history.loaded', messages: [] });
        return;
      }
      const history = await readMessages(selected, isAuthorityCurrent);
      if (!isAuthorityCurrent()) return;
      const lastRunId = [...history.messages].reverse().find((message) => message.runId)?.runId;
      let run: AgentRun | null = null;
      if (lastRunId) run = (await getAgentRun(projectId, lastRunId)).run;
      if (isAuthorityCurrent()) {
        selectionRef.current = selected;
        setConversationId(selected);
        setHistoryReady(pageKey);
        dispatch({ type: 'history.loaded', messages: retainMessages(history), run });
      }
    } catch (error) {
      if (isAuthorityCurrent()) {
        setHistoryReady(null);
        dispatch({
          type: 'history.failed',
          message: error instanceof Error ? error.message : '无法加载对话记录',
        });
      }
    }
  }, [projectId, pageId, pageKey, captureSession, readMessages, retainMessages]);

  useEffect(() => {
    sessionToken.current = Symbol();
    selectionRef.current = undefined;
    // Cancel the initial load when StrictMode immediately disposes the mount.
    const initial = window.setTimeout(() => {
      setConversationId(null);
      setHistoryReady(null);
      clearMessages();
      dispatch({ type: 'reset' });
      void loadAuthority();
    }, 0);
    return () => {
      window.clearTimeout(initial);
      sessionToken.current = null;
    };
  }, [clearMessages, loadAuthority]);

  useEffect(
    () =>
      subscribeBackendStatus((status) => {
        setHistoryReady(null);
        authorityRequestRef.current += 1;
        if (status === 'ready') void loadAuthority();
        else dispatch({ type: 'connection.changed', connection: 'recovering' });
      }),
    [loadAuthority],
  );

  useEffect(
    () =>
      usePendingOperations.subscribe((next, previous) => {
        if (
          !sendingRef.current &&
          !next.agents[pageKey] &&
          !next.agentPreparations[pageKey] &&
          (previous.agents[pageKey] || previous.agentPreparations[pageKey])
        ) {
          // A request initiated by an unmounted view has settled. Recheck the backend
          // before releasing the new view's editing lock.
          selectionRef.current = undefined;
          clearMessages();
          setHistoryReady(null);
          void Promise.all([loadAuthority(), refreshPageActivity()]);
        }
      }),
    [clearMessages, pageKey, loadAuthority, refreshPageActivity],
  );

  const [updatedConversationId, setUpdatedConversationId] = useState<string>();
  const target = useTaskNavigation((state) => state.target);
  const wasActive = useRef(active);
  useEffect(() => {
    const returning = active && !wasActive.current;
    wasActive.current = active;
    if (!active || sendingRef.current || pending || preparing) return;
    if (target?.projectId === projectId && target.pageId === pageId) {
      const timer = window.setTimeout(() => {
        if (useTaskNavigation.getState().target !== target || sendingRef.current) return;
        selectionRef.current = target.conversationId;
        setConversationId(target.conversationId);
        clearMessages();
        setHistoryReady(null);
        dispatch({ type: 'reset' });
        useTaskNavigation.setState({ target: undefined });
        void loadAuthority();
      }, 0);
      return () => window.clearTimeout(timer);
    } else if (returning) void loadAuthority();
  }, [active, target, projectId, pageId, pending, preparing, clearMessages, loadAuthority]);

  useEffect(
    () =>
      pageTaskUpdates.subscribe(({ update }) => {
        if (update?.projectId !== projectId || update.pageId !== pageId) return;
        void refreshPageActivity(true);
        if (selectionRef.current !== update.conversationId) {
          setUpdatedConversationId(update.conversationId);
        } else if (!sendingRef.current && !pending && !preparing) {
          setHistoryReady(null);
          void loadAuthority();
        }
      }),
    [projectId, pageId, refreshPageActivity, loadAuthority, pending, preparing],
  );
  if (updatedConversationId && updatedConversationId === conversationId)
    setUpdatedConversationId(undefined);

  const task = state.run?.projectTask;
  const pendingProjectRetry = usePendingOperations((store) => {
    const action = store.projectRunActions[projectId];
    return action?.kind === 'resume' &&
      task?.runId === action.input.runId &&
      task?.pageRunId === action.input.expectedPageRunId
      ? action
      : undefined;
  });

  useEffect(() => {
    if (!active || !pendingProjectRetry || pendingProjectRetry.inFlight) return;
    const controller = new AbortController();
    void observeProjectRunAction(pendingProjectRetry, controller.signal)
      .then((run) => {
        if (run && !controller.signal.aborted) {
          setHistoryReady(null);
          void Promise.all([loadAuthority(), refreshPageActivity(true)]);
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [active, pendingProjectRetry, loadAuthority, refreshPageActivity]);

  useEffect(() => {
    if (!active || task?.status !== 'running') return;
    const timer = window.setInterval(() => {
      if (!sendingRef.current) void loadAuthority();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [task?.status, active, loadAuthority]);

  const activeRunId = state.run && isRunActive(state.stage) ? state.run.runId : null;
  const clarification = state.run?.clarification;

  useAgentEvents({
    projectId,
    pageId,
    runId: activeRunId,
    lastEventId: state.lastEventId,
    onWorkingCommitted: pageActivity.observeCommit,
    dispatch,
    reconcile: async (terminal) => {
      if (terminal) setHistoryReady(null);
      await Promise.all([loadAuthority(), refreshPageActivity(true)]);
    },
  });

  const observedRunId = pageActivity.snapshot?.activeRun?.runId;
  const observedConversationId = pageActivity.snapshot?.activeRun?.conversationId;
  const selectedRunId = state.run?.runId;
  useEffect(() => {
    if (
      !sendingRef.current &&
      conversationId &&
      conversationId === observedConversationId &&
      observedRunId !== selectedRunId
    )
      void loadAuthority();
  }, [conversationId, observedRunId, observedConversationId, selectedRunId, loadAuthority]);

  const pageRun = pageActivity.snapshot?.activeRun ?? null;
  const activity =
    !pageActivity.snapshot || pending || preparing || pendingProjectRetry
      ? 'unknown'
      : pageRun || activeRunId || task?.status === 'running'
        ? 'running'
        : 'idle';
  const canSend = activity === 'idle' && historyReady === pageKey;

  const [baseline, setBaseline] = useState<AgentBaseline | null>(null);
  const changes = useAgentChanges(projectId, pageId, conversationId, state.run, baseline);
  const submit = useAgentSubmission({
    setBaseline,
    projectId,
    pageId,
    pageKey,
    canSend,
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
  });
  const send = useCallback((text: string) => submit({ text }), [submit]);

  const [rejectedClarification, setRejectedClarification] = useState<string | null>(null);
  const selectClarification = useCallback(
    async (elementId: string): Promise<void> => {
      const clarification = state.run?.clarification;
      const candidate = clarification?.candidates?.find((item) => item.elementId === elementId);
      if (!state.run || !clarification || !candidate) throw new Error('澄清选项不存在');
      const authority = authorityRequestRef.current;
      const isSessionCurrent = captureSession();
      const working = await schemaService.workingState(projectId, pageId);
      if (!isSessionCurrent() || authority !== authorityRequestRef.current) return;
      if (working.workingVersion !== clarification.baseWorkingVersion) {
        setRejectedClarification(clarification.clarificationId);
        throw new Error('选项已过期，请重新描述你的需求');
      }
      await submit({
        text: `选择澄清项：${candidate.label}`,
        clarification: {
          runId: state.run.runId,
          clarificationId: clarification.clarificationId,
          selectedElementId: candidate.elementId,
        },
      });
    },
    [pageId, projectId, state.run, submit, captureSession],
  );

  const cancel = useCallback(async (): Promise<void> => {
    if (!state.run || !isRunActive(state.stage)) return;
    const isSessionCurrent = captureSession();
    await cancelAgentRun(projectId, state.run.runId, nanoid());
    if (isSessionCurrent()) await Promise.all([loadAuthority(), refreshPageActivity(true)]);
  }, [captureSession, loadAuthority, projectId, refreshPageActivity, state.run, state.stage]);

  const failedRun = state.run;
  const retryMessage =
    failedRun &&
    !failedRun.resultWorkingVersion &&
    !isAgentCommitRetryBlocked(failedRun.errorCode) &&
    ['failed', 'cancelled', 'interrupted'].includes(failedRun.status)
      ? state.messages.find(
          (message) => message.role === 'user' && message.runId === failedRun.runId,
        )
      : undefined;
  const retryText = retryMessage?.content.blocks.every((block) => block.type === 'text')
    ? messageText(retryMessage).trim()
    : '';
  // Clarification and preview repair need fresh evidence from their original UI.
  const retryRunId =
    retryText && !retryText.startsWith('选择澄清项：') ? failedRun?.runId : undefined;

  const delegated = Boolean(task || /^project_[a-f0-9]{32}_\d+$/.test(failedRun?.requestId ?? ''));
  const retry = useCallback(async (): Promise<void> => {
    const request = usePendingOperations.getState().agents[pageKey];
    if (request) {
      const text = request.input.content.blocks
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('\n');
      await submit({ text }, request.input);
      return;
    }
    if (pendingProjectRetry) {
      if (sendingRef.current || pendingProjectRetry.inFlight) return;
      sendingRef.current = true;
      setHistoryReady(null);
      const current = captureSession();
      try {
        await sendProjectRunAction(pendingProjectRetry, true);
      } finally {
        sendingRef.current = false;
        if (current()) await Promise.all([loadAuthority(), refreshPageActivity(true)]);
      }
      return;
    }
    if (retryRunId) {
      if (!canSend) throw new Error('请等待页面运行状态确认后再重试');
      if (delegated) {
        if (!task || task.pageRunId !== retryRunId || task.status !== 'retryable')
          throw new Error('请在项目对话中查看最新任务');
        if (sendingRef.current) return;
        sendingRef.current = true;
        const current = captureSession();
        setHistoryReady(null);
        try {
          if (usePendingOperations.getState().projectRunActions[projectId])
            throw new Error('请先在项目对话中确认上一项操作的结果');
          const run = await projectAgentService.getRun(projectId, task.runId);
          if (!current()) return;
          if (
            !['failed', 'interrupted', 'cancelled'].includes(run.status) ||
            run.steps.find((step) => step.status !== 'completed')?.receipt?.pageRunId !== retryRunId
          )
            throw new Error('页面任务已更新，请查看最新状态');
          await sendProjectRunAction(
            {
              kind: 'resume',
              before: run.updatedAt,
              inFlight: false,
              input: {
                projectId,
                runId: task.runId,
                expectedPageRunId: retryRunId,
                submissionId: nanoid(),
              },
            },
            false,
          );
        } finally {
          sendingRef.current = false;
          if (current()) await Promise.all([loadAuthority(), refreshPageActivity(true)]);
        }
        return;
      }
      await submit({ text: retryText, retryOfRunId: retryRunId });
    } else await Promise.all([loadAuthority(), refreshPageActivity(true)]);
  }, [
    canSend,
    pendingProjectRetry,
    pageKey,
    loadAuthority,
    refreshPageActivity,
    retryRunId,
    retryText,
    submit,
    delegated,
    task,
    projectId,
    captureSession,
  ]);

  const selectConversation = (id: string | null): boolean => {
    const operations = usePendingOperations.getState();
    if (
      activity !== 'idle' ||
      sendingRef.current ||
      operations.agents[pageKey] ||
      operations.agentPreparations[pageKey] ||
      selectionRef.current === id
    )
      return false;
    selectionRef.current = id;
    setConversationId(id);
    clearMessages();
    setHistoryReady(null);
    dispatch({ type: 'reset' });
    void loadAuthority();
    return true;
  };

  return {
    changes,
    state: pageActivity.error && !state.error ? { ...state, error: pageActivity.error } : state,
    activity,
    canSend,
    updatedConversationId:
      task && task.conversationId !== conversationId ? task.conversationId : updatedConversationId,
    hasRetryableRun: Boolean(
      retryRunId && (!delegated || (task?.status === 'retryable' && task.pageRunId === retryRunId)),
    ),
    committedWorkingVersion: pageActivity.committedWorkingVersion,
    hasOlderMessages,
    loadingOlderMessages,
    loadOlderMessages,
    conversationId,
    selectConversation,
    pendingSubmission: Boolean(
      (pending && !pending.inFlight) || (pendingProjectRetry && !pendingProjectRetry.inFlight),
    ),
    clarificationExpired: Boolean(
      clarification &&
      (rejectedClarification === clarification.clarificationId ||
        (workingVersion !== undefined && workingVersion !== clarification.baseWorkingVersion)),
    ),
    send,
    repair: (evidence: RuntimeRepairEvidence, workingVersion: number) =>
      submit({
        text: '分析并修复这次预览交互中选中的节点故障。',
        repair: { evidence, workingVersion },
      }),
    selectClarification,
    cancel,
    retry,
    refresh: async () => {
      await Promise.all([loadAuthority(), refreshPageActivity(true)]);
    },
  };
};
