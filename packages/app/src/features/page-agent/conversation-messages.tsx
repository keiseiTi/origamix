import { Fragment, type ReactNode } from 'react';
import { Spinner } from '@origamix/ui';
import type { AgentMessage } from '@origamix/shared';

import { MessageMarkdown } from '@/components/chat/message-markdown';
import { ClarificationContent } from '@/components/chat/clarification-content';
import { useAppExtensions } from '@/extensions';

import { AgentChangeDialog, type UndoChange } from './agent-change-dialog';
import { messageText } from './agent-chat-state';
import type { AgentChatSession } from './use-agent-chat';

const AssistantReply = ({
  message,
  session,
}: {
  message: AgentMessage;
  session: AgentChatSession;
}) => {
  const ComponentRequest = useAppExtensions().slots?.componentRequest;
  const { state, clarificationExpired, canSend, conversationId } = session;
  const { run } = state;
  const text = messageText(message);
  const retried =
    message.runId &&
    ((run?.retryOfRunId === message.runId && run.status === 'completed') ||
      (run?.runId === message.runId && run.projectTask?.status === 'completed'));
  if (retried)
    return (
      <details>
        <summary className='cursor-pointer text-sm text-muted-foreground'>
          上次请求已重试成功
        </summary>
        <MessageMarkdown content={text} />
      </details>
    );
  // Never attach a live component request to an older assistant message.
  if (
    !run?.clarification ||
    run.runId !== message.runId ||
    text.trim() !== run.clarification.question.trim()
  )
    return <MessageMarkdown content={text} />;
  return (
    <>
      <ClarificationContent question={run.clarification.question} />
      {run.clarification.componentRequest && clarificationExpired && (
        <p className='text-muted-foreground'>页面已变化，请按当前页面重新提出组件需求。</p>
      )}
      {ComponentRequest &&
        run.clarification.componentRequest &&
        !clarificationExpired &&
        canSend &&
        run.conversationId === conversationId && (
          <ComponentRequest key={run.runId} run={run} refresh={session.refresh} />
        )}
    </>
  );
};

export const ConversationMessages = ({
  projectId,
  pageId,
  onUndo,
  session,
  currentUserMessageId,
  progress,
}: {
  projectId: string;
  pageId: string;
  onUndo: UndoChange;
  session: AgentChatSession;
  currentUserMessageId?: string;
  progress: ReactNode;
}) => {
  const { state, activity, canSend } = session;
  if (!state.messages.length && state.connection === 'recovering')
    return (
      <div className='flex items-center gap-2 text-zinc-500' role='status'>
        <Spinner className='size-3.5' />
        正在恢复对话…
      </div>
    );
  if (!state.messages.length && !state.error)
    return (
      <p className='rounded-xl border border-dashed border-zinc-200 p-4 text-center text-zinc-500 dark:border-zinc-700 dark:text-zinc-400'>
        {'可以从“创建一个表单表格”开始。'}
      </p>
    );
  return (
    <ol className='space-y-4' aria-label='对话记录'>
      {state.messages
        .filter((message) => message.role !== 'system')
        .map((message) => (
          <Fragment key={message.messageId}>
            <li className={message.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
              <div
                className={
                  message.role === 'user'
                    ? 'max-w-[82%] rounded-2xl bg-zinc-100 px-4 py-2.5 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100'
                    : 'max-w-[88%] min-w-0 text-zinc-700 dark:text-zinc-200'
                }
              >
                {message.role === 'assistant' ? (
                  <>
                    <AssistantReply message={message} session={session} />
                    {message.runId &&
                      session.conversationId &&
                      message.conversationId === session.conversationId && (
                        <AgentChangeDialog
                          key={session.conversationId + ':' + message.runId}
                          scope={{
                            projectId,
                            pageId,
                            runId: message.runId,
                            conversationId: session.conversationId,
                          }}
                          disabled={activity !== 'idle' || !canSend}
                          onUndo={onUndo}
                        />
                      )}
                  </>
                ) : (
                  messageText(message)
                )}
              </div>
            </li>
            {message.messageId === currentUserMessageId && progress && (
              <li className='pt-2'>{progress}</li>
            )}
          </Fragment>
        ))}
    </ol>
  );
};
