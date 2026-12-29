import { SwitchModelRetry } from '@/components/chat/switch-model-retry';
import { isAgentCommitRetryBlocked } from '@origamix/shared';
import { Button } from '@origamix/ui';
import { ProjectPageSteps } from './project-page-steps';
import { ProjectClarification } from './project-clarification';
import type { RunStepProps } from './project-run-view';
export const ProjectAgentRunSteps = ({
  run,
  pages,
  visible,
  disabled,
  onResume,
  onDecide,
  onOpenPage,
}: RunStepProps) => {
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

      <ProjectPageSteps
        run={run}
        pages={pages}
        disabled={disabled}
        visible={visible}
        onDecide={onDecide}
        onOpenPage={onOpenPage}
        review={!!review}
      />
      <ProjectClarification
        run={run}
        pages={pages}
        disabled={disabled}
        onResume={onResume}
        onOpenPage={onOpenPage}
      />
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
