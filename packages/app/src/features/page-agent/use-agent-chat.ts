import { useWorkbench } from '@/store/workbench';
import { useBackendServices } from '@/services/context';

import { useAgentChanges, type AgentBaseline, type AgentChanges } from './use-agent-changes';
import { type RuntimeRepairEvidence } from '@origamix/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

import { pageOperationKey } from '@/store/pending-operations';

import {
  retryDelegatedPageRun,
  observeProjectRunAction,
  sendProjectRunAction,
} from '@/hooks/project-run-action';

import { type AgentChatState, resolveChatRetry, isRunActive } from './agent-chat-state';
import { nanoid } from 'nanoid';
import { useAgentSession } from './use-agent-session';
import { usePageAgentActivity } from './use-page-agent-activity';
import { useAgentEvents } from './use-agent-events';
import { useAgentSubmission } from './use-agent-submission';

export type AgentChatSession = {
  state: AgentChatState;
  changes?: AgentChanges;
  activity: 'unknown' | 'idle' | 'running';
  pendingSubmission: boolean;
  canSend: boolean;
  hasRetryableRun: boolean;
  updatedConversationId?: string;
  committedWorkingVersion: number | null;
  collaboratorActive?: boolean;
  sharedWorkingVersion?: number;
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
  const workbench = useWorkbench();
  const { usePendingOperations, useTaskNavigation, pageTaskUpdates } = workbench;
  const { projectAgentService, schemaService, cancelAgentRun } = useBackendServices();
  const sendingRef = useRef(false);
  const pageKey = pageOperationKey(projectId, pageId);
  const pending = usePendingOperations((value) => value.agents[pageKey]);
  const preparing = usePendingOperations((value) => value.agentPreparations[pageKey]);
  const pageActivity = usePageAgentActivity(projectId, pageId, active);
  const { refresh: refreshPageActivity, acceptRun } = pageActivity;
  const {
    state,
    dispatch,
    historyReady,
    setHistoryReady,
    selectionRef,
    conversationId,
    setConversationId,
    authorityRequestRef,
    captureSession,
    readMessages,
    retainMessages,
    clearMessages,
    loadOlderMessages,
    hasOlderMessages,
    loadingOlderMessages,
    loadAuthority,
  } = useAgentSession(projectId, pageId, pageKey);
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
    [
      selectionRef,
      setHistoryReady,
      clearMessages,
      pageKey,
      loadAuthority,
      refreshPageActivity,
      usePendingOperations,
    ],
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
  }, [
    dispatch,
    selectionRef,
    setConversationId,
    setHistoryReady,
    active,
    target,
    projectId,
    pageId,
    pending,
    preparing,
    clearMessages,
    loadAuthority,
    useTaskNavigation,
  ]);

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
    [
      selectionRef,
      setHistoryReady,
      projectId,
      pageId,
      refreshPageActivity,
      loadAuthority,
      pending,
      preparing,
      pageTaskUpdates,
    ],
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
    void observeProjectRunAction(
      workbench,
      projectAgentService,
      pendingProjectRetry,
      controller.signal,
    )
      .then((run) => {
        if (run && !controller.signal.aborted) {
          setHistoryReady(null);
          void Promise.all([loadAuthority(), refreshPageActivity(true)]);
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [
    setHistoryReady,
    active,
    pendingProjectRetry,
    loadAuthority,
    refreshPageActivity,
    projectAgentService,
    workbench,
  ]);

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
      : pageActivity.snapshot.collaboratorActive ||
          pageRun ||
          activeRunId ||
          task?.status === 'running'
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
    [state.run, authorityRequestRef, captureSession, schemaService, projectId, pageId, submit],
  );

  const cancel = useCallback(async (): Promise<void> => {
    if (!state.run || !isRunActive(state.stage)) return;
    const isSessionCurrent = captureSession();
    await cancelAgentRun(projectId, state.run.runId, nanoid());
    if (isSessionCurrent()) await Promise.all([loadAuthority(), refreshPageActivity(true)]);
  }, [
    cancelAgentRun,
    captureSession,
    loadAuthority,
    projectId,
    refreshPageActivity,
    state.run,
    state.stage,
  ]);

  const { retryRunId, retryText, delegated } = resolveChatRetry(state);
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
    if (!pendingProjectRetry && !retryRunId) {
      await Promise.all([loadAuthority(), refreshPageActivity(true)]);
      return;
    }
    if (!pendingProjectRetry) {
      if (!canSend) throw new Error('请等待页面运行状态确认后再重试');
      if (!delegated) {
        await submit({ text: retryText, retryOfRunId: retryRunId });
        return;
      }
      if (!task || task.pageRunId !== retryRunId || task.status !== 'retryable')
        throw new Error('请在项目对话中查看最新任务');
    }
    if (sendingRef.current || pendingProjectRetry?.inFlight) return;
    sendingRef.current = true;
    setHistoryReady(null);
    const current = captureSession();
    try {
      if (pendingProjectRetry)
        await sendProjectRunAction(workbench, projectAgentService, pendingProjectRetry, true);
      else if (task && retryRunId)
        await retryDelegatedPageRun(
          workbench,
          projectAgentService,
          projectId,
          task.runId,
          retryRunId,
          current,
        );
    } finally {
      sendingRef.current = false;
      if (current()) await Promise.all([loadAuthority(), refreshPageActivity(true)]);
    }
  }, [
    usePendingOperations,
    pageKey,
    pendingProjectRetry,
    retryRunId,
    setHistoryReady,
    captureSession,
    submit,
    loadAuthority,
    refreshPageActivity,
    canSend,
    delegated,
    task,
    retryText,
    workbench,
    projectAgentService,
    projectId,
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
    collaboratorActive: pageActivity.snapshot?.collaboratorActive,
    sharedWorkingVersion: pageActivity.snapshot?.sharedWorkingVersion,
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
