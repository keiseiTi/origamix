import { useEffect, useRef, useState, type RefObject } from 'react';
import { useWorkbench } from '@/store/workbench';
import type { useAgentSession } from './use-agent-session';
import type { usePageAgentActivity } from './use-page-agent-activity';

// Reconcile task links and background updates with the conversation currently on screen.
export const useConversationNavigation = ({
  projectId,
  pageId,
  pageKey,
  active,
  busy,
  sendingRef,
  session,
  refreshPageActivity,
}: {
  projectId: string;
  pageId: string;
  pageKey: string;
  active: boolean;
  busy: boolean;
  sendingRef: RefObject<boolean>;
  session: ReturnType<typeof useAgentSession>;
  refreshPageActivity: ReturnType<typeof usePageAgentActivity>['refresh'];
}) => {
  const { usePendingOperations, useTaskNavigation, pageTaskUpdates } = useWorkbench();
  const {
    selectionRef,
    clearMessages,
    setHistoryReady,
    loadAuthority,
    setConversationId,
    dispatch,
    conversationId,
  } = session;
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
      sendingRef,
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
    if (!active || sendingRef.current || busy) return;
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
    sendingRef,
    dispatch,
    selectionRef,
    setConversationId,
    setHistoryReady,
    active,
    target,
    projectId,
    pageId,
    busy,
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
        } else if (!sendingRef.current && !busy) {
          setHistoryReady(null);
          void loadAuthority();
        }
      }),
    [
      sendingRef,
      selectionRef,
      setHistoryReady,
      projectId,
      pageId,
      refreshPageActivity,
      loadAuthority,
      busy,
      pageTaskUpdates,
    ],
  );
  if (updatedConversationId && updatedConversationId === conversationId)
    setUpdatedConversationId(undefined);

  return updatedConversationId;
};
