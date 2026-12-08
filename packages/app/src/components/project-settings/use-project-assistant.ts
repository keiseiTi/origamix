import { useEffect, useRef, useState } from 'react';
import { toast } from '@origamix/ui';
import { nanoid } from 'nanoid';
import {
  isProjectAssistantResult,
  type ProjectAssistantResult,
  type ProjectAssistantRequest,
} from '@origamix/shared';
import { usePreferencesStore } from '@/store/preferences';
import { request } from '@/services/request';

type Turn = { message: string; result: ProjectAssistantResult };
type Conversation = { id: string; updatedAt: string; turns: Turn[] };
const emptyTurns: Turn[] = [];

export const useProjectAssistant = (projectId: string) => {
  const hasModelApiKey = usePreferencesStore((state) => state.hasModelApiKey);
  const configurationRequired = hasModelApiKey === false;
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const input = drafts[conversationId ?? 'new'] ?? '';
  const turns = conversations.find(({ id }) => id === conversationId)?.turns ?? emptyTurns;
  const setInput = (value: string) => {
    setDrafts((current) => ({ ...current, [conversationId ?? 'new']: value }));
  };
  const [pending, setPending] = useState('');
  const submitted = useRef<AbortController | null>(null);
  useEffect(() => () => submitted.current?.abort(), []);
  const submit = async () => {
    const message = input.trim();
    if (!message || message.length > 4000 || submitted.current || configurationRequired) return;
    const controller = new AbortController();
    submitted.current = controller;
    setInput('');
    setPending(message);
    try {
      const result = await request(
        '/projects/assistant/chat',
        {
          projectId,
          message,
          history: turns.slice(-4).flatMap((turn) => [
            { role: 'user' as const, text: turn.message },
            { role: 'assistant' as const, text: turn.result.text },
          ]),
        } satisfies ProjectAssistantRequest,
        isProjectAssistantResult,
        controller.signal,
      );
      if (submitted.current !== controller || controller.signal.aborted) return;
      const id = conversationId ?? nanoid();
      const updatedAt = new Date().toISOString();
      setConversations((current) => [
        { id, updatedAt, turns: [...turns, { message, result }] },
        ...current.filter((item) => item.id !== id),
      ]);
      setConversationId(id);
    } catch (error) {
      if (submitted.current !== controller || controller.signal.aborted) return;
      setInput(message);
      toast.add({
        title: error instanceof Error ? error.message : '项目助手请求失败，请重试',
        type: 'error',
      });
    } finally {
      if (submitted.current === controller && !controller.signal.aborted) {
        submitted.current = null;
        setPending('');
      }
    }
  };

  return {
    input,
    setInput,
    turns,
    pending,
    configurationRequired,
    submit,
    conversationId,
    conversations,
    selectConversation: (id: string | null) => {
      if (submitted.current) return;
      if (id === null) setDrafts((current) => ({ ...current, new: '' }));
      setConversationId(id);
    },
    cancel: () => {
      submitted.current?.abort();
      submitted.current = null;
      setInput(pending);
      setPending('');
    },
  };
};
