import { useAppExtensions } from '@/extensions';
import { useWorkbench } from '@/store/workbench';
import { ClarificationContent } from '@/components/chat/clarification-content';
import { SwitchModelRetry } from '@/components/chat/switch-model-retry';
import { AgentChangeDialog, type UndoChange } from './agent-change-dialog';
import { SchemaChanges } from '@/features/history/schema-changes';
import { useErrorToast } from '@/hooks/use-error-toast';
import { ChatComposer } from '../../components/chat/chat-composer';
import { Button, Spinner } from '@origamix/ui';
import { ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';

import { isRunActive, messageText } from './agent-chat-state';
import { ChatWelcome } from '../../components/chat/chat-welcome';
import { MessageMarkdown } from '../../components/chat/message-markdown';
import type { AgentChatSession } from './use-agent-chat';
import type { PageApplyStatus } from '@/features/workspace/hooks/use-page-apply-state';

const stageLabels = {
  queued: '已排队',
  preparing: '正在准备',
  reasoning: '正在处理请求',
  reading: '正在读取内容',
  deciding: '正在整理结果',
  validating: '正在校验',
  repairing: '正在修正',
  committing: '正在保存',
  cancelling: '正在停止',
  completed: '已完成',
  failed: '失败',
  cancelled: '已停止',
  interrupted: '已中断',
} as const;

const ProgressSteps = ({ messages }: { messages: string[] }): React.JSX.Element => {
  const [expanded, setExpanded] = useState(false);
  const latest = messages.at(-1);

  return (
    <div className='max-w-[88%] text-xs text-zinc-500 dark:text-zinc-400' aria-label='处理进度'>
      {expanded && messages.length > 1 && (
        <ol className='mb-1 space-y-1 border-l border-zinc-200 pl-3 dark:border-zinc-700'>
          {messages.slice(0, -1).map((message, index) => (
            <li key={`${index}:${message}`}>{message}</li>
          ))}
        </ol>
      )}
      <button
        type='button'
        className='flex min-h-7 max-w-full items-center gap-1.5 rounded-md px-1 text-left transition-colors hover:bg-zinc-100 hover:text-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary dark:hover:bg-zinc-800 dark:hover:text-zinc-200'
        aria-label={expanded ? '收起处理步骤' : '展开全部处理步骤'}
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        <span className='min-w-0' aria-live='polite'>
          {latest}
        </span>
        {expanded ? (
          <ChevronUp size={14} className='shrink-0' />
        ) : (
          <ChevronDown size={14} className='shrink-0' />
        )}
      </button>
    </div>
  );
};

export const ChatWorkspace = ({
  projectId,
  onUndo,
  pageId,
  pageName,
  draft,
  onDraftChange,
  session,
  onConfigureModel,
  onClarificationHover,
  composerFooter,
  applyStatus,
}: {
  projectId: string;
  onUndo: UndoChange;
  pageId: string;
  pageName: string;
  composerFooter?: ReactNode;
  applyStatus: PageApplyStatus;
  draft: string;
  onDraftChange: (draft: string) => void;
  session: AgentChatSession;
  onConfigureModel?: () => void;
  onClarificationHover?: (elementId: string | null) => void;
}): React.JSX.Element => {
  const ComponentRequest = useAppExtensions().slots?.componentRequest;
  const { useWorkbenchStore, useModelStatus } = useWorkbench();
  const changePageMode = useWorkbenchStore((state) => state.changePageMode);
  const hasModelApiKey = useModelStatus((state) => state.hasModelApiKey);
  const {
    state,
    activity,
    canSend,
    hasRetryableRun,
    hasOlderMessages,
    loadingOlderMessages,
    loadOlderMessages,
    pendingSubmission,
    clarificationExpired,
    send,
    selectClarification,
    cancel,
    retry,
  } = session;
  const scrollRef = useRef<HTMLDivElement>(null);
  const previousTail = useRef<{ id: string | undefined; conversationId: string | null } | null>(
    null,
  );
  const scrollRestore = useRef<{
    conversationId: string | null;
    firstId: string | undefined;
    bottom: number;
  } | null>(null);
  const [interactionError, setInteractionError] = useState<string | null>(null);
  const reportError = (error: unknown) =>
    setInteractionError(error instanceof Error ? error.message : '操作失败，请重试');

  const retryButton = (label: string, disabled = false) => (
    <Button
      size='xs'
      variant='ghost'
      disabled={disabled}
      onClick={() => {
        setInteractionError(null);
        void retry().catch(reportError);
      }}
    >
      <RotateCcw />
      {label}
    </Button>
  );

  const conversationId = session.conversationId;
  const tailId = state.messages.at(-1)?.messageId;
  const firstId = state.messages[0]?.messageId;
  const active = Boolean(state.run) && isRunActive(state.stage);
  const modelConfigurationRequired = hasModelApiKey === false;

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
    setInteractionError(null);
    try {
      await loadOlderMessages();
    } catch (error) {
      scrollRestore.current = null;
      reportError(error);
    }
  };

  const currentUserMessageId = [...state.messages]
    .reverse()
    .find((message) => message.runId === state.run?.runId && message.role === 'user')?.messageId;

  const progress = state.run?.projectTask?.status !== 'completed' &&
    state.progressHistory.length > 0 && (
      <ProgressSteps key={state.run?.runId ?? 'pending'} messages={state.progressHistory} />
    );

  const submit = async (): Promise<void> => {
    if (!draft.trim() || !canSend || modelConfigurationRequired) return;
    try {
      await send(draft);
    } catch {
      // The hook keeps the actionable error and the draft remains available.
    }
  };

  useErrorToast(interactionError);
  useErrorToast(state.error);

  return (
    <div ref={scrollRef} className='agent-chat-scrollbar min-h-0 flex-1 overflow-y-auto'>
      <div className='mx-auto flex min-h-full w-[min(780px,calc(100%-40px))] flex-col sm:w-[min(780px,calc(100%-64px))]'>
        <div className='flex-1 py-8 pb-7'>
          <ChatWelcome
            title={`准备好修改“${pageName}”`}
            description='在当前页面搭建和调整内容。页面修改会保留为草稿，由你决定何时保存版本。'
          />
          {hasOlderMessages && (
            <Button
              className='mb-4'
              size='sm'
              variant='outline'
              disabled={loadingOlderMessages}
              onClick={() => void loadEarlier()}
            >
              {loadingOlderMessages ? '正在加载…' : '加载更早消息'}
            </Button>
          )}
          {state.connection === 'recovering' && state.messages.length === 0 ? (
            <div className='flex items-center gap-2 text-zinc-500' role='status'>
              <Spinner className='size-3.5' />
              正在恢复对话…
            </div>
          ) : state.messages.length === 0 && !state.error ? (
            <p className='rounded-xl border border-dashed border-zinc-200 p-4 text-center text-zinc-500 dark:border-zinc-700 dark:text-zinc-400'>
              {'可以从“创建一个表单表格”开始。'}
            </p>
          ) : (
            <ol className='space-y-4' aria-label='对话记录'>
              {state.messages
                .filter((message) => message.role !== 'system')
                .map((message) => (
                  <Fragment key={message.messageId}>
                    <li
                      className={
                        message.role === 'user' ? 'flex justify-end' : 'flex justify-start'
                      }
                    >
                      <div
                        className={
                          message.role === 'user'
                            ? 'max-w-[82%] rounded-2xl bg-zinc-100 px-4 py-2.5 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100'
                            : 'max-w-[88%] min-w-0 text-zinc-700 dark:text-zinc-200'
                        }
                      >
                        {message.role === 'assistant' ? (
                          <>
                            {message.runId &&
                            ((state.run?.retryOfRunId === message.runId &&
                              state.run.status === 'completed') ||
                              (state.run?.runId === message.runId &&
                                state.run.projectTask?.status === 'completed')) ? (
                              <details>
                                <summary className='cursor-pointer text-sm text-muted-foreground'>
                                  上次请求已重试成功
                                </summary>
                                <MessageMarkdown content={messageText(message)} />
                              </details>
                            ) : state.run?.clarification &&
                              state.run.runId === message.runId &&
                              messageText(message).trim() ===
                                state.run.clarification.question.trim() ? (
                              <>
                                <ClarificationContent question={state.run.clarification.question} />
                                {state.run.clarification.componentRequest &&
                                  clarificationExpired && (
                                    <p className='text-muted-foreground'>
                                      页面已变化，请按当前页面重新提出组件需求。
                                    </p>
                                  )}
                                {ComponentRequest &&
                                  state.run.clarification.componentRequest &&
                                  !clarificationExpired &&
                                  canSend &&
                                  state.run.conversationId === conversationId && (
                                    <ComponentRequest
                                      key={state.run.runId}
                                      run={state.run}
                                      refresh={session.refresh}
                                    />
                                  )}
                              </>
                            ) : (
                              <MessageMarkdown content={messageText(message)} />
                            )}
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
          )}
          {session.changes && (
            <div className='mt-3 rounded-lg border border-border p-3'>
              {typeof session.changes === 'string' ? (
                <p className='text-xs text-muted-foreground'>
                  {session.changes === 'expired'
                    ? '草稿已有后续修改，请从回复下方查看本次修改记录。'
                    : '未能读取即时摘要，请从回复下方查看修改记录。'}
                </p>
              ) : (
                <SchemaChanges key={state.run?.runId} {...session.changes} title='本次 AI 修改' />
              )}
            </div>
          )}
          {!currentUserMessageId && progress && <div className='mt-4'>{progress}</div>}
          {state.streamedText && (
            <div
              className='mt-4 max-w-[88%] min-w-0 text-zinc-700 dark:text-zinc-200'
              aria-live='polite'
            >
              <MessageMarkdown content={state.streamedText} />
            </div>
          )}
          {state.stage && (state.stage !== 'completed' || !progress) && (
            <div className='mt-3 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400'>
              <span role='status'>
                {state.run?.projectTask?.status === 'completed'
                  ? '项目任务已重试成功'
                  : state.run?.projectTask?.status === 'running'
                    ? '项目任务正在继续'
                    : stageLabels[state.stage]}
                {active && state.connection === 'connecting' ? ' · 正在连接实时进度' : ''}
                {active && state.connection === 'connected' ? ' · 实时进度已连接' : ''}
                {active && state.connection === 'recovering' ? ' · 正在恢复实时进度' : ''}
              </span>
              {hasRetryableRun && !pendingSubmission && (
                <>
                  {retryButton('重试', !canSend || modelConfigurationRequired)}
                  {state.run && (
                    <SwitchModelRetry
                      key={state.run.runId}
                      disabled={!canSend}
                      onContinue={retry}
                    />
                  )}
                  {state.run?.status === 'failed' && (
                    <span className='w-full break-all'>本次模型 {state.run.modelRef}</span>
                  )}
                  {state.run?.status === 'failed' &&
                    ['QUOTA_EXHAUSTED', 'INSUFFICIENT_BALANCE'].includes(
                      state.run.errorCode ?? '',
                    ) && (
                      <span className='w-full text-destructive'>
                        {state.run.errorCode === 'QUOTA_EXHAUSTED'
                          ? '模型可用额度已用完。'
                          : '模型账户余额不足。'}
                      </span>
                    )}
                </>
              )}
            </div>
          )}
          {session.updatedConversationId && (
            <div className='mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground'>
              项目助手已更新此页面的对话
              <Button
                size='xs'
                variant='outline'
                disabled={activity !== 'idle'}
                onClick={() => session.selectConversation(session.updatedConversationId!)}
              >
                查看最新对话
              </Button>
            </div>
          )}
          {state.committedWorkingVersion && (
            <div className='mt-3 flex items-center gap-2' role='status'>
              <span className='text-xs text-success'>本次修改已写入页面草稿。</span>
              {applyStatus === 'draft_unsaved' && (
                <span className='text-xs text-muted-foreground'>当前页面有未保存的修改。</span>
              )}
              <Button size='sm' variant='ghost' onClick={() => void changePageMode(pageId, 'edit')}>
                查看页面草稿
              </Button>
            </div>
          )}
          {state.run?.clarification?.candidates?.length ? (
            <div className='mt-4 min-w-0 rounded-xl border border-border bg-card p-3 text-card-foreground'>
              <p className='mb-2 text-xs text-zinc-500 dark:text-zinc-400'>
                {clarificationExpired ? '选项已过期，请重新描述需求。' : '请选择要修改的元素：'}
              </p>
              <div className='flex flex-wrap gap-2'>
                {state.run.clarification.candidates.map((candidate, index) => (
                  <Button
                    key={candidate.elementId}
                    className='h-auto max-w-full py-1.5 text-left whitespace-normal wrap-anywhere'
                    size='sm'
                    variant='outline'
                    disabled={clarificationExpired || !canSend}
                    onMouseEnter={() => onClarificationHover?.(candidate.elementId)}
                    onMouseLeave={() => onClarificationHover?.(null)}
                    onFocus={() => onClarificationHover?.(candidate.elementId)}
                    onBlur={() => onClarificationHover?.(null)}
                    onClick={() => {
                      setInteractionError(null);
                      void selectClarification(candidate.elementId).catch(reportError);
                    }}
                  >
                    {String.fromCharCode(65 + index)} · {candidate.label}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
          {state.progressMessage && active && (
            <p
              className='mt-3 text-xs text-zinc-500 dark:text-zinc-400'
              role='status'
              aria-live='polite'
            >
              {state.progressMessage}
            </p>
          )}
          {pendingSubmission ? (
            <div className='mt-3 flex items-center gap-1.5 text-xs text-muted-foreground'>
              <span>上次发送结果待确认</span>
              {retryButton('重试', modelConfigurationRequired)}
            </div>
          ) : state.error && !canSend && !active && !hasRetryableRun ? (
            <div className='mt-3'>{retryButton('重新连接')}</div>
          ) : null}
        </div>
        <ChatComposer
          value={draft}
          onChange={onDraftChange}
          onSubmit={() => void submit()}
          onCancel={() => {
            setInteractionError(null);
            void cancel().catch(reportError);
          }}
          running={active}
          disabled={!canSend || modelConfigurationRequired}
          configurationRequired={modelConfigurationRequired}
          onConfigureModel={onConfigureModel}
          contextLabel='当前页面'
          footerContent={composerFooter}
          placeholder={
            modelConfigurationRequired
              ? '请先配置 模型 API Key'
              : activity === 'running'
                ? '当前页面的 Agent 运行结束后可继续发送'
                : !canSend
                  ? '正在确认页面状态…'
                  : '描述你想创建或修改的页面'
          }
        />
      </div>
    </div>
  );
};
