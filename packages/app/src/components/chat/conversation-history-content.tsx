import { Button, DialogClose, DialogContent, DialogHeader, DialogTitle } from '@origamix/ui';
import { Check, LoaderCircle, MessageSquare, MessagesSquare } from 'lucide-react';

type ConversationHistoryItem = {
  conversationId: string;
  title: string;
  updatedAt: string;
};

export const ConversationHistoryContent = ({
  title,
  conversations,
  currentId,
  onSelect,
  loading = false,
  failure,
  onRetry,
  onLoadMore,
}: {
  title: string;
  conversations: readonly ConversationHistoryItem[];
  currentId: string | null | undefined;
  onSelect: (conversationId: string) => void;
  loading?: boolean;
  failure?: string | null;
  onRetry?: () => void;
  onLoadMore?: () => void;
}) => (
  <DialogContent className='flex h-[30rem] max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[40rem]'>
    <DialogHeader className='shrink-0 border-b border-border px-5 py-4 pr-12'>
      <DialogTitle className='leading-5'>{title}</DialogTitle>
    </DialogHeader>
    <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain p-2' aria-busy={loading}>
      {conversations.length > 0 && (
        <ul className='space-y-1'>
          {conversations.map(({ conversationId, title, updatedAt }) => {
            const current = conversationId === currentId;
            return (
              <li key={conversationId}>
                <DialogClose
                  render={
                    <Button
                      variant='ghost'
                      className='h-auto w-full justify-start gap-3 rounded-lg border border-transparent px-3 py-2.5 text-left focus-visible:ring-inset aria-[current=true]:border-border aria-[current=true]:bg-accent aria-[current=true]:text-accent-foreground'
                      aria-current={current}
                      onClick={() => onSelect(conversationId)}
                    />
                  }
                >
                  <MessageSquare
                    size={16}
                    className='shrink-0 text-muted-foreground'
                    aria-hidden='true'
                  />
                  <span className='grid min-w-0 flex-1 gap-1'>
                    <span className='truncate' title={title}>
                      {title}
                    </span>
                    <time
                      className='text-xs font-normal text-muted-foreground'
                      dateTime={updatedAt}
                    >
                      {new Date(updatedAt).toLocaleString()}
                    </time>
                  </span>
                  {current && <Check size={16} className='shrink-0' aria-hidden='true' />}
                </DialogClose>
              </li>
            );
          })}
        </ul>
      )}
      {!conversations.length && !loading && !failure && (
        <div className='grid min-h-full content-center justify-items-center gap-3 px-4 py-6 text-muted-foreground'>
          <span className='grid size-10 place-items-center rounded-lg bg-muted'>
            <MessagesSquare size={18} aria-hidden='true' />
          </span>
          <p>暂无对话记录</p>
        </div>
      )}
    </div>
    {(loading || failure || onLoadMore) && (
      <div className='flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-border px-4 py-3'>
        {loading ? (
          <p role='status' className='flex items-center gap-2 text-xs text-muted-foreground'>
            <LoaderCircle size={14} className='motion-safe:animate-spin' aria-hidden='true' />
            正在加载对话…
          </p>
        ) : failure ? (
          <>
            <p role='alert' className='min-w-0 flex-1 wrap-anywhere text-xs text-destructive'>
              {failure}
            </p>
            <Button size='sm' variant='outline' onClick={onRetry}>
              重新加载
            </Button>
          </>
        ) : (
          <Button size='sm' variant='outline' onClick={onLoadMore}>
            加载更多
          </Button>
        )}
      </div>
    )}
  </DialogContent>
);
