import { errorMessage } from '@/lib/error-message';
import { useBackendServices } from '@/services/context';
import { ToolbarTooltip } from '@/features/workspace/toolbar/toolbar-icon-button';
import { Button, Dialog, DialogTrigger } from '@origamix/ui';
import { History } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ListConversationsResponse } from '@origamix/shared';
import { ConversationHistoryContent } from '@/components/chat/conversation-history-content';

import type { AgentChatSession } from './use-agent-chat';

type ConversationActionsProps = {
  projectId: string;
  pageId: string;
  agent: Pick<AgentChatSession, 'conversationId' | 'activity' | 'selectConversation'>;
};

const ConversationHistory = ({ projectId, pageId, agent }: ConversationActionsProps) => {
  const { listConversations } = useBackendServices();
  const [history, setHistory] = useState<ListConversationsResponse | null>(null);
  const [offset, setOffset] = useState(0);
  const [failure, setFailure] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let disposed = false;
    void listConversations(projectId, pageId, offset)
      .then((result) => {
        if (disposed) return;
        setHistory((current) => {
          const previous = offset ? (current?.conversations ?? []) : [];
          const seen = new Set(previous.map((item) => item.conversationId));
          return {
            ...result,
            conversations: [
              ...previous,
              ...result.conversations.filter((item) => !seen.has(item.conversationId)),
            ],
          };
        });
      })
      .catch((error: unknown) => {
        if (!disposed) setFailure(errorMessage(error, '无法加载对话历史'));
      });
    return () => {
      disposed = true;
    };
  }, [projectId, pageId, offset, attempt, listConversations]);

  const nextOffset = history?.nextOffset;
  const loading = !failure && (!history || nextOffset === offset);

  return (
    <ConversationHistoryContent
      title='页面对话历史'
      conversations={history?.conversations ?? []}
      currentId={agent.conversationId}
      onSelect={agent.selectConversation}
      loading={loading}
      failure={failure}
      onRetry={() => {
        setFailure(null);
        setAttempt((value) => value + 1);
      }}
      onLoadMore={nextOffset === undefined ? undefined : () => setOffset(nextOffset)}
    />
  );
};

export const ConversationHistoryDialog = ({
  active,
  projectId,
  pageId,
  agent,
}: ConversationActionsProps & { active: boolean }) => {
  const [historyOpen, setHistoryOpen] = useState(false);
  const available = active && agent.activity === 'idle';
  if (!available && historyOpen) setHistoryOpen(false);

  return (
    <Dialog
      open={available && historyOpen}
      onOpenChange={(open) => setHistoryOpen(available && open)}
    >
      <ToolbarTooltip
        label={available ? '对话历史' : '对话历史 · 当前暂不可用'}
        disabled={!available}
        trigger={
          <DialogTrigger
            render={
              <Button size='icon-sm' variant='ghost' aria-label='对话历史' disabled={!available} />
            }
          >
            <History size={16} />
          </DialogTrigger>
        }
      />
      {available && historyOpen && (
        <ConversationHistory projectId={projectId} pageId={pageId} agent={agent} />
      )}
    </Dialog>
  );
};
