import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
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
      <DialogContent>
        <DialogTitle>对话历史</DialogTitle>
        <div className='max-h-[50dvh] space-y-1 overflow-y-auto'>
          {!projectAgent.conversations.length && (
            <p className='text-muted-foreground'>暂无对话记录</p>
          )}
          {projectAgent.conversations.map(({ id, title, updatedAt }) => (
            <DialogClose
              key={id}
              render={
                <Button
                  className='flex h-auto w-full justify-between gap-3 py-2 text-left'
                  variant={id === projectAgent.conversationId ? 'secondary' : 'ghost'}
                  aria-current={id === projectAgent.conversationId}
                  onClick={() => void projectAgent.selectConversation(id)}
                />
              }
            >
              <span className='min-w-0 truncate' title={title}>
                {title}
              </span>
              <time className='shrink-0 text-xs text-muted-foreground' dateTime={updatedAt}>
                {new Date(updatedAt).toLocaleString()}
              </time>
            </DialogClose>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  </>
);
