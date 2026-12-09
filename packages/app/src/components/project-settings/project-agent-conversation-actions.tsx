import { ConversationHistoryContent } from '@/components/agent-chat/conversation-history-content';
import {
  Button,
  Dialog,
  DialogTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@origamix/ui';
import { History, MessageSquarePlus } from 'lucide-react';
import type { useProjectAgent } from './use-project-agent';

export const ProjectAgentConversationActions = ({
  projectAgent,
}: {
  projectAgent: ReturnType<typeof useProjectAgent>;
}) => (
  <>
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size='icon-sm'
            variant='ghost'
            aria-label='新建对话'
            disabled={projectAgent.conversationActionsDisabled}
            onClick={() => void projectAgent.selectConversation(null)}
          />
        }
      >
        <MessageSquarePlus size={16} />
      </TooltipTrigger>
      <TooltipContent side='bottom'>新建对话</TooltipContent>
    </Tooltip>
    <Dialog>
      <Tooltip>
        <TooltipTrigger
          render={
            <DialogTrigger
              render={
                <Button
                  size='icon-sm'
                  variant='ghost'
                  aria-label='对话历史'
                  disabled={projectAgent.conversationActionsDisabled}
                />
              }
            />
          }
        >
          <History size={16} />
        </TooltipTrigger>
        <TooltipContent side='bottom'>对话历史</TooltipContent>
      </Tooltip>
      <ConversationHistoryContent
        title='项目对话历史'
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
