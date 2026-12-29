import { useRef, useEffect } from 'react';
import type { AgentChatSession } from './use-agent-chat';

export const useConversationScroll = (session: AgentChatSession, active: boolean) => {
  const { state, loadOlderMessages } = session;
  const scrollRef = useRef<HTMLDivElement>(null);
  const previousTail = useRef<{ id: string | undefined; conversationId: string | null } | null>(
    null,
  );
  const scrollRestore = useRef<{
    conversationId: string | null;
    firstId: string | undefined;
    bottom: number;
  } | null>(null);
  const conversationId = session.conversationId;
  const tailId = state.messages.at(-1)?.messageId;
  const firstId = state.messages[0]?.messageId;

  // Prepending older messages must preserve the reader's distance from the end.
  useEffect(() => {
    const container = scrollRef.current;
    const previous = previousTail.current;
    previousTail.current = { id: tailId, conversationId };
    const restore = scrollRestore.current;
    if (restore && restore.conversationId !== conversationId) scrollRestore.current = null;
    if (container && restore?.conversationId === conversationId && restore.firstId !== firstId) {
      scrollRestore.current = null;
      container.scrollTop = container.scrollHeight - restore.bottom;
      return;
    }
    if (
      container &&
      (tailId !== previous?.id ||
        conversationId !== previous?.conversationId ||
        (active && container.scrollHeight - container.scrollTop - container.clientHeight < 80))
    )
      container.scrollTo({ top: container.scrollHeight });
  }, [
    active,
    conversationId,
    firstId,
    state.messages,
    state.streamedText,
    state.progressHistory,
    tailId,
  ]);

  const loadEarlier = async () => {
    const container = scrollRef.current;
    if (!container) return;
    scrollRestore.current = {
      conversationId,
      firstId,
      bottom: container.scrollHeight - container.scrollTop,
    };
    try {
      await loadOlderMessages();
    } catch (error) {
      scrollRestore.current = null;
      throw error;
    }
  };

  return { scrollRef, loadEarlier };
};
