import { errorMessage } from '@/lib/error-message';
import { useBackendServices } from '@/services/context';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { AgentRun } from '@origamix/shared';

import { agentChatReducer, initialAgentChatState } from './agent-chat-state';
import { useConversationMessages } from './use-conversation-messages';

export const useAgentSession = (projectId: string, pageId: string, pageKey: string) => {
  const {
    listConversations,
    getAgentRun,
    client: { subscribeBackendStatus },
  } = useBackendServices();
  const [state, dispatch] = useReducer(agentChatReducer, initialAgentChatState);
  const sessionToken = useRef<symbol | null>(null);
  const authorityRequestRef = useRef(0);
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
          message: errorMessage(error, '无法加载对话记录'),
        });
      }
    }
  }, [
    captureSession,
    readMessages,
    getAgentRun,
    projectId,
    listConversations,
    pageId,
    pageKey,
    retainMessages,
  ]);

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
    [loadAuthority, subscribeBackendStatus],
  );

  return {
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
  };
};
