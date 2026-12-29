import { ClarificationContent } from '@/components/chat/clarification-content';
import { SwitchModelRetry } from '@/components/chat/switch-model-retry';
import { MessageMarkdown } from '@/components/chat/message-markdown';
import {
  CheckCircle2,
  Circle,
  CircleAlert,
  MessageCircleQuestion,
  Eye,
  FileText,
  LoaderCircle,
  MessagesSquare,
  Pencil,
} from 'lucide-react';
import { isAgentCommitRetryBlocked } from '@origamix/shared';
import { PageDeletionWarning } from '@/components/page-deletion-warning';
import { useEffect, useState } from 'react';
import { Button, Input } from '@origamix/ui';
import type { ProjectAgentDecision, ProjectAgentResume, ProjectAgentRun } from '@origamix/shared';
import { ProjectPageAgentProgress } from './project-page-agent-progress';
import type { PageItem } from '@/store/workspace';

const stepTitles = {
  create_page: '创建页面',
  run_page_agent: '生成页面内容',
  delete_page: '删除页面',
};

const stepStatus = {
  pending: '待执行',
  skipped: '已跳过',
  running: '执行中',
  completed: '已完成',
  failed: '未完成',
  awaiting_clarification: '等待补充',
  awaiting_confirmation: '等待确认',
};

const saveStatus = { draft: '草稿待保存', saved: '已保存', review: '需要核对草稿' };

type Step = ProjectAgentRun['steps'][number];
const RunningTime = ({ startedAt }: { startedAt: string }) => {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(
      () => setSeconds(Math.max(0, Math.floor((Date.now() - Date.parse(startedAt)) / 1000))),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [startedAt]);
  return seconds > 0 ? (
    <span>
      {Math.floor(seconds / 60)} 分 {seconds % 60} 秒
    </span>
  ) : null;
};

const groupPages = (steps: Step[]) => {
  const groups = new Map<string, Step[]>();
  for (const step of steps) {
    const action = step.action;
    const target = action?.kind === 'run_page_agent' ? action.target : undefined;
    const createdBy = target && 'createdBy' in target ? target.createdBy : undefined;
    const pageId =
      step.receipt?.pageId ??
      (target && 'pageId' in target
        ? target.pageId
        : steps.find((item) => item.stepId === createdBy)?.receipt?.pageId);
    const key =
      step.kind === 'delete_page'
        ? 'delete:' + step.stepId
        : pageId
          ? 'page:' + pageId
          : 'step:' + (createdBy ?? step.stepId);
    const group = groups.get(key) ?? [];
    group.push(step);
    groups.set(key, group);
  }
  return [...groups.values()];
};

export const ProjectAgentRunSteps = ({
  run,
  pages,
  visible,
  disabled,
  onResume,
  onDecide,
  onOpenPage,
}: {
  run: ProjectAgentRun;
  pages: PageItem[];
  visible: boolean;
  disabled: boolean;
  onResume: (
    selection?: Pick<
      ProjectAgentResume,
      'pageId' | 'optionId' | 'message' | 'newPage' | 'skipStepId'
    >,
  ) => void;
  onDecide: (operationId: string, decision: ProjectAgentDecision['decision']) => void;
  onOpenPage: (pageId: string, mode: 'preview' | 'edit' | 'chat', conversationId?: string) => void;
}) => {
  const [answer, setAnswer] = useState('');
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const paused = run.status === 'awaiting_clarification';
  const pending = run.steps.find((step) => step.status === 'awaiting_clarification');
  const clarification = pending?.clarification ?? run.result?.clarification;
  const pageClarification = pending?.receipt?.pageClarification;
  const componentPage = pageClarification?.componentRequest && pending?.receipt;
  const review =
    run.status === 'awaiting_confirmation' && !run.planReview?.decision
      ? run.planReview
      : undefined;
  const failed = run.steps.find((step) => step.status === 'failed');
  const retryable =
    run.planReview?.decision !== 'reject' &&
    ['failed', 'interrupted', 'cancelled'].includes(run.status) &&
    !run.steps.some(
      (step) =>
        step.confirmation?.decision === 'reject' || isAgentCommitRetryBlocked(step.errorCode),
    );
  const candidates = clarification?.candidatePageIds ?? [];

  return (
    <>
      {!!run.usage?.length && (
        <details className='text-xs text-muted-foreground'>
          <summary className='cursor-pointer'>
            模型用量 ·{' '}
            {run.usage
              .reduce((sum, item) => sum + item.inputTokens + item.outputTokens, 0)
              .toLocaleString()}{' '}
            tokens
          </summary>
          <ul className='space-y-1 py-2'>
            {run.usage.map((entry, i) => (
              <li className='wrap-anywhere' key={i}>
                {
                  {
                    configured: '项目规划 · 已配置模型',
                    environment: '项目规划 · 环境配置',
                    injected: '项目规划 · 注入模型',
                    page: '页面任务',
                  }[entry.source]
                }{' '}
                {entry.stepId} · {entry.modelRef} · 输入 {entry.inputTokens} / 输出{' '}
                {entry.outputTokens} · {entry.modelCalls} 次调用 ·{' '}
                {(entry.durationMs / 1000).toFixed(1)} 秒
              </li>
            ))}
          </ul>
        </details>
      )}
      {run.steps.length > 0 && (
        <ol className='space-y-2' aria-label='项目任务步骤'>
          {groupPages(run.steps).map((group) => {
            const first = group[0]!;
            const current =
              group.find((item) => item.status !== 'completed' && item.status !== 'skipped') ??
              group.at(-1)!;
            const action = first.action;
            const lastReceipt = [...group].reverse().find((item) => item.receipt)?.receipt;
            const pageId =
              lastReceipt?.pageId ??
              (action && action.kind !== 'create_page' && 'pageId' in action.target
                ? action.target.pageId
                : undefined);
            const name =
              pages.find((item) => item.id === pageId)?.name ??
              (action?.kind === 'create_page' ? action.page.name : first.confirmation?.name);
            const summary =
              current.status === 'failed' && group.some((item) => item.status === 'completed')
                ? '部分完成'
                : stepStatus[current.status];
            return (
              <li
                key={first.stepId}
                className='min-w-0 space-y-3 rounded-xl border border-border bg-card p-4 text-sm text-card-foreground shadow-sm'
              >
                <div className='flex flex-wrap items-center gap-2'>
                  <FileText className='size-4 shrink-0 text-muted-foreground' aria-hidden />
                  <strong className='min-w-0 wrap-anywhere'>
                    {name ?? stepTitles[first.kind]}
                  </strong>
                  <span className='rounded-md bg-muted px-2 py-0.5 text-xs'>{summary}</span>
                  {lastReceipt?.saveState && (
                    <span className='text-xs text-muted-foreground'>
                      {saveStatus[lastReceipt.saveState]}
                    </span>
                  )}
                </div>
                {group.map((step) => {
                  const Icon =
                    step.status === 'completed'
                      ? CheckCircle2
                      : step.status === 'running'
                        ? LoaderCircle
                        : step.status === 'failed'
                          ? CircleAlert
                          : Circle;
                  return (
                    <div key={step.stepId} className='space-y-1'>
                      <div className='flex flex-wrap items-center gap-2 text-xs text-muted-foreground'>
                        <Icon
                          size={14}
                          aria-hidden
                          className={
                            step.status === 'completed'
                              ? 'text-success'
                              : step.status === 'failed'
                                ? 'text-destructive'
                                : step.status === 'running'
                                  ? 'animate-spin'
                                  : undefined
                          }
                        />
                        {stepTitles[step.kind]} · {stepStatus[step.status]}
                        {visible && step.status === 'running' && run.status === 'running' && (
                          <RunningTime key={run.updatedAt} startedAt={run.updatedAt} />
                        )}
                        {step.receipt?.workingVersion && step.status === 'completed' ? (
                          <span>
                            草稿 v{step.receipt.workingVersion}
                            {step.receipt.operationCount
                              ? ' · ' + step.receipt.operationCount + ' 项操作'
                              : ''}
                          </span>
                        ) : null}
                        {step.attempt && !step.response ? (
                          <span>第 {step.attempt} 次重试</span>
                        ) : null}
                      </div>
                      {review && step.action?.kind === 'create_page' && (
                        <p className='text-xs text-muted-foreground'>/{step.action.page.slug}</p>
                      )}
                      {review && step.action?.kind === 'run_page_agent' && (
                        <div className='space-y-1 wrap-anywhere'>
                          <p>{step.action.instruction}</p>
                          <ul className='list-inside list-disc text-xs text-muted-foreground'>
                            {step.action.acceptance.map((item, i) => (
                              <li key={i}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {step.confirmation && (
                        <p className='wrap-break-word'>
                          {step.confirmation.projectName} / {step.confirmation.name} · /
                          {step.confirmation.slug}
                        </p>
                      )}
                      {run.status === 'awaiting_confirmation' &&
                        step.status === 'awaiting_confirmation' &&
                        step.confirmation && (
                          <div className='space-y-2'>
                            <PageDeletionWarning />
                            <div className='flex flex-wrap gap-2'>
                              <Button
                                size='sm'
                                variant='outline'
                                disabled={disabled}
                                onClick={() =>
                                  step.confirmation &&
                                  onDecide(step.confirmation.operationId, 'reject')
                                }
                              >
                                拒绝删除
                              </Button>
                              <Button
                                size='sm'
                                variant='destructive'
                                disabled={disabled}
                                onClick={() =>
                                  step.confirmation &&
                                  onDecide(step.confirmation.operationId, 'approve')
                                }
                              >
                                确认删除
                              </Button>
                            </div>
                          </div>
                        )}
                      {step.kind === 'run_page_agent' && step.receipt?.pageRunId && (
                        <ProjectPageAgentProgress
                          key={step.receipt.pageRunId}
                          projectId={run.projectId}
                          pageId={step.receipt.pageId}
                          runId={step.receipt.pageRunId}
                          visible={visible}
                        />
                      )}
                      {step.message &&
                      step.status === 'completed' &&
                      step.kind === 'run_page_agent' ? (
                        <details className='min-w-0'>
                          <summary className='w-fit cursor-pointer py-1 text-xs text-muted-foreground hover:text-foreground'>
                            生成详情
                          </summary>
                          <div className='max-h-80 overflow-auto rounded-lg bg-muted/40 p-3 wrap-anywhere'>
                            <MessageMarkdown content={step.message} />
                          </div>
                        </details>
                      ) : step.message &&
                        (step.status !== 'completed' || step.message === '使用已有页面') ? (
                        <p className='whitespace-pre-wrap wrap-break-word'>{step.message}</p>
                      ) : null}
                    </div>
                  );
                })}
                {pageId && first.kind !== 'delete_page' && (
                  <div className='flex flex-wrap gap-2 border-t border-border pt-3'>
                    <Button size='sm' onClick={() => onOpenPage(pageId, 'preview')}>
                      <Eye />
                      预览草稿
                    </Button>
                    <Button size='sm' variant='outline' onClick={() => onOpenPage(pageId, 'edit')}>
                      <Pencil />
                      打开页面
                    </Button>
                    {lastReceipt?.pageConversationId && (
                      <Button
                        size='sm'
                        variant='ghost'
                        onClick={() => onOpenPage(pageId, 'chat', lastReceipt.pageConversationId)}
                      >
                        <MessagesSquare />
                        查看对话
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {paused && (clarification || pageClarification) && (
        <div className='min-w-0 space-y-3 rounded-xl border border-border bg-card p-4 text-sm text-card-foreground shadow-sm'>
          <div className='flex items-center gap-2 font-medium'>
            <MessageCircleQuestion className='size-4 text-primary' aria-hidden />
            需要你确认
          </div>
          <ClarificationContent
            question={pageClarification?.question ?? clarification?.question ?? ''}
          />
          <div className='flex flex-wrap gap-2 empty:hidden [&_button]:h-auto [&_button]:max-w-full [&_button]:py-1.5 [&_button]:text-left [&_button]:whitespace-normal [&_button]:wrap-anywhere'>
            {componentPage?.pageId && componentPage.pageConversationId && (
              <Button
                size='sm'
                onClick={() =>
                  onOpenPage(componentPage.pageId!, 'chat', componentPage.pageConversationId)
                }
              >
                处理组件申请
              </Button>
            )}
            {candidates.map((id) => (
              <Button
                key={id}
                size='sm'
                variant='outline'
                disabled={disabled}
                onClick={() => onResume({ pageId: id })}
              >
                {pages.find((page) => page.id === id)?.name ?? id}
              </Button>
            ))}
            {pageClarification?.candidates?.map((candidate) => (
              <Button
                key={candidate.elementId}
                size='sm'
                variant='outline'
                disabled={disabled}
                onClick={() => onResume({ optionId: candidate.elementId })}
              >
                {candidate.label}
              </Button>
            ))}
          </div>
          {pending?.kind === 'create_page' && pending.clarification && (
            <form
              className='flex flex-wrap gap-2'
              onSubmit={(event) => {
                event.preventDefault();
                if (!disabled && name.trim() && slug.trim())
                  onResume({ newPage: { name: name.trim(), slug: slug.trim() } });
              }}
            >
              <Input
                className='min-w-0 flex-1 basis-40'
                value={name}
                onChange={(event) => setName(event.target.value)}
                aria-label='新页面名称'
                placeholder='新页面名称'
                maxLength={80}
                required
              />
              <Input
                className='min-w-0 flex-1 basis-40'
                value={slug}
                onChange={(event) => setSlug(event.target.value)}
                aria-label='新页面标识'
                placeholder='页面标识，例如 patients'
                pattern='[a-z0-9]+(-[a-z0-9]+)*'
                maxLength={128}
                required
              />
              <Button type='submit' size='sm' disabled={disabled || !name.trim() || !slug.trim()}>
                使用新名称
              </Button>
            </form>
          )}
          {(!pending || pageClarification) && (
            <form
              className='flex items-center gap-2 border-t border-border pt-3'
              onSubmit={(event) => {
                event.preventDefault();
                const message = answer.trim();
                if (!disabled && message) onResume({ message });
              }}
            >
              <Input
                className='min-w-0 flex-1'
                disabled={disabled}
                placeholder='输入你的选择或补充说明'
                value={answer}
                onChange={(event) => setAnswer(event.target.value)}
                aria-label='补充说明'
                maxLength={4000}
              />
              <Button type='submit' className='shrink-0' disabled={disabled || !answer.trim()}>
                继续
              </Button>
            </form>
          )}
        </div>
      )}
      {review && (
        <div className='flex flex-wrap gap-2'>
          <Button
            size='sm'
            disabled={disabled}
            onClick={() => onDecide(review.operationId, 'approve')}
          >
            确认计划并生成
          </Button>
          <Button
            size='sm'
            variant='outline'
            disabled={disabled}
            onClick={() => onDecide(review.operationId, 'reject')}
          >
            放弃计划
          </Button>
        </div>
      )}
      {run.planReview?.decision === 'reject' && (
        <p className='text-sm text-muted-foreground'>已放弃计划，可以调整需求后重新发送。</p>
      )}
      {retryable && (
        <div className='flex flex-wrap items-center gap-2'>
          <Button size='sm' variant='outline' disabled={disabled} onClick={() => onResume()}>
            {run.steps.length ? '继续未完成步骤' : '重试'}
          </Button>
          {run.status === 'failed' && failed && failed.kind !== 'delete_page' && (
            <Button
              size='sm'
              variant='outline'
              disabled={disabled}
              onClick={() => onResume({ skipStepId: failed.stepId })}
            >
              跳过此页并继续
            </Button>
          )}
          {visible &&
            (!run.steps.length ||
              run.steps.find((step) => step.status !== 'completed' && step.status !== 'skipped')
                ?.kind === 'run_page_agent') && (
              <SwitchModelRetry
                key={run.updatedAt}
                disabled={disabled}
                progress={
                  run.steps.length
                    ? `已完成 ${run.steps.filter((step) => step.status === 'completed').length}/${run.steps.length} 个步骤，将从未完成的步骤继续。`
                    : undefined
                }
                onContinue={() => onResume()}
              />
            )}
        </div>
      )}
    </>
  );
};
