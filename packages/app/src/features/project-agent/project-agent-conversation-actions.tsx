import { ToolbarTooltip } from '@/features/workspace/toolbar/toolbar-icon-button';
import { ConversationHistoryContent } from '@/components/chat/conversation-history-content';
import { Button, Dialog, DialogTrigger } from '@origamix/ui';
import { History, MessageSquarePlus } from 'lucide-react';
import type { useProjectAgent } from './use-project-agent';

export const ProjectAgentConversationActions = ({
  projectAgent,
}: {
  projectAgent: ReturnType<typeof useProjectAgent>;
}) => (
  <>
    <ToolbarTooltip
      label='新建对话'
      disabled={projectAgent.conversationActionsDisabled}
      trigger={
        <Button
          size='icon-sm'
          variant='ghost'
          aria-label='新建对话'
          disabled={projectAgent.conversationActionsDisabled}
          onClick={() => void projectAgent.selectConversation(null)}
        >
          <MessageSquarePlus aria-hidden='true' />
        </Button>
      }
    />
    <Dialog>
      <ToolbarTooltip
        label='对话历史'
        disabled={projectAgent.conversationActionsDisabled}
        trigger={
          <DialogTrigger
            render={
              <Button
                size='icon-sm'
                variant='ghost'
                aria-label='对话历史'
                disabled={projectAgent.conversationActionsDisabled}
              />
            }
          >
            <History size={16} />
          </DialogTrigger>
        }
      />
      <ConversationHistoryContent
        title='项目对话历史'
        loading={projectAgent.loadingMore}
        failure={projectAgent.moreFailure}
        onRetry={projectAgent.loadMore}
        onLoadMore={projectAgent.loadMore}
        conversations={projectAgent.conversations.map(({ id, title, updatedAt }) => ({
          conversationId: id,
          title,
          updatedAt,
        }))}
        currentId={projectAgent.conversationId}
        onSelect={(id) => void projectAgent.selectConversation(id)}
      />
    </Dialog>
  </>
);
