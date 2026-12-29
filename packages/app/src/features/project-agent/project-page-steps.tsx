import { MessageMarkdown } from '@/components/chat/message-markdown';
import {
  CheckCircle2,
  Circle,
  CircleAlert,
  Eye,
  FileText,
  LoaderCircle,
  MessagesSquare,
  Pencil,
} from 'lucide-react';
import { PageDeletionWarning } from '@/components/page-deletion-warning';
import { useEffect, useState } from 'react';
import { Button } from '@origamix/ui';
import {
  groupPages,
  describePage,
  stepStatus,
  type Step,
  type RunStepProps,
} from './project-run-view';
import { ProjectPageAgentProgress } from './project-page-agent-progress';
const stepTitles = {
  create_page: '创建页面',
  run_page_agent: '生成页面内容',
  delete_page: '删除页面',
};

const saveStatus = { draft: '草稿待保存', saved: '已保存', review: '需要核对草稿' };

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

type PageStepsProps = Omit<RunStepProps, 'onResume'> & { review: boolean };
const statusIcons = {
  completed: [CheckCircle2, 'text-success'],
  running: [LoaderCircle, 'animate-spin'],
  failed: [CircleAlert, 'text-destructive'],
} as const;
const StepDetails = ({
  step,
  run,
  disabled,
  visible,
  onDecide,
  review,
}: Pick<PageStepsProps, 'run' | 'visible' | 'disabled' | 'onDecide' | 'review'> & {
  step: Step;
}) => {
  const { status } = step;
  const [Icon, iconClass] =
    status === 'completed' || status === 'running' || status === 'failed'
      ? statusIcons[status]
      : [Circle, undefined];
  return (
    <div className='space-y-1'>
      <div className='flex flex-wrap items-center gap-2 text-xs text-muted-foreground'>
        <Icon size={14} aria-hidden className={iconClass} />
        {stepTitles[step.kind]} · {stepStatus[step.status]}
        {visible && step.status === 'running' && run.status === 'running' && (
          <RunningTime key={run.updatedAt} startedAt={run.updatedAt} />
        )}
        {step.receipt?.workingVersion && step.status === 'completed' ? (
          <span>
            草稿 v{step.receipt.workingVersion}
            {step.receipt.operationCount ? ' · ' + step.receipt.operationCount + ' 项操作' : ''}
          </span>
        ) : null}
        {step.attempt && !step.response ? <span>第 {step.attempt} 次重试</span> : null}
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
          {step.confirmation.projectName} / {step.confirmation.name} · /{step.confirmation.slug}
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
                  step.confirmation && onDecide(step.confirmation.operationId, 'reject')
                }
              >
                拒绝删除
              </Button>
              <Button
                size='sm'
                variant='destructive'
                disabled={disabled}
                onClick={() =>
                  step.confirmation && onDecide(step.confirmation.operationId, 'approve')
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
      {step.message && step.status === 'completed' && step.kind === 'run_page_agent' ? (
        <details className='min-w-0'>
          <summary className='w-fit cursor-pointer py-1 text-xs text-muted-foreground hover:text-foreground'>
            生成详情
          </summary>
          <div className='max-h-80 overflow-auto rounded-lg bg-muted/40 p-3 wrap-anywhere'>
            <MessageMarkdown content={step.message} />
          </div>
        </details>
      ) : step.message && (step.status !== 'completed' || step.message === '使用已有页面') ? (
        <p className='whitespace-pre-wrap wrap-break-word'>{step.message}</p>
      ) : null}
    </div>
  );
};
export const ProjectPageSteps = ({
  run,
  pages,
  visible,
  disabled,
  onDecide,
  onOpenPage,
  review,
}: PageStepsProps) => {
  if (!run.steps.length) return null;
  return (
    <ol className='space-y-2' aria-label='项目任务步骤'>
      {groupPages(run.steps).map((group) => {
        const { first, lastReceipt, pageId, name, summary } = describePage(group, pages);
        return (
          <li
            key={first.stepId}
            className='min-w-0 space-y-3 rounded-xl border border-border bg-card p-4 text-sm text-card-foreground shadow-sm'
          >
            <div className='flex flex-wrap items-center gap-2'>
              <FileText className='size-4 shrink-0 text-muted-foreground' aria-hidden />
              <strong className='min-w-0 wrap-anywhere'>{name ?? stepTitles[first.kind]}</strong>
              <span className='rounded-md bg-muted px-2 py-0.5 text-xs'>{summary}</span>
              {lastReceipt?.saveState && (
                <span className='text-xs text-muted-foreground'>
                  {saveStatus[lastReceipt.saveState]}
                </span>
              )}
            </div>

            {group.map((step) => (
              <StepDetails
                key={step.stepId}
                step={step}
                run={run}
                disabled={disabled}
                visible={visible}
                onDecide={onDecide}
                review={review}
              />
            ))}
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
  );
};
