import { PageDeletionWarning } from '@/components/page-deletion-warning';
import { useState } from 'react';
import { Button, Input } from '@origamix/ui';
import type { ProjectAgentDecision, ProjectAgentResume, ProjectAgentRun } from '@origamix/shared';
import { ProjectPageAgentProgress } from './project-page-agent-progress';
import type { PageItem } from '@/store/workspace';

const stepTitles = {
  create_page: '创建页面',
  run_page_agent: '页面 Agent',
  delete_page: '删除页面',
};

const stepStatus = {
  pending: '待执行',
  running: '执行中',
  completed: '已完成',
  failed: '未完成',
  awaiting_clarification: '等待补充',
  awaiting_confirmation: '等待确认',
};

const saveStatus = { draft: '草稿待保存', saved: '已保存', review: '需要核对草稿' };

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
    selection?: Pick<ProjectAgentResume, 'pageId' | 'optionId' | 'message' | 'newPage'>,
  ) => void;
  onDecide: (operationId: string, decision: ProjectAgentDecision['decision']) => void;
  onOpenPage: (pageId: string) => void;
}) => {
  const [answer, setAnswer] = useState('');
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const paused = run.status === 'awaiting_clarification';
  const pending = run.steps.find((step) => step.status === 'awaiting_clarification');
  const clarification = pending?.clarification ?? run.result?.clarification;
  const pageClarification = pending?.receipt?.pageClarification;
  const retryable =
    ['failed', 'interrupted', 'cancelled'].includes(run.status) &&
    !run.steps.some((step) => step.confirmation?.decision === 'reject');
  const candidates = clarification?.candidatePageIds ?? [];

  return (
    <>
      {run.steps.length > 0 && (
        <ol className='space-y-2' aria-label='项目任务步骤'>
          {run.steps.map((step) => (
            <li key={step.stepId} className='space-y-1 rounded-xl border border-border p-3 text-sm'>
              <div className='flex flex-wrap items-center gap-x-2'>
                <strong>{stepTitles[step.kind]}</strong>
                <span className='text-muted-foreground'>
                  {step.receipt?.saveState
                    ? saveStatus[step.receipt.saveState]
                    : stepStatus[step.status]}
                </span>
              </div>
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
              {step.message && (
                <p className='whitespace-pre-wrap wrap-break-word'>{step.message}</p>
              )}
              {step.receipt && step.kind !== 'delete_page' && (
                <Button
                  size='sm'
                  variant='outline'
                  onClick={() => step.receipt && onOpenPage(step.receipt.pageId)}
                >
                  打开页面
                </Button>
              )}
            </li>
          ))}
        </ol>
      )}
      {paused && (clarification || pageClarification) && (
        <div className='space-y-2 rounded-xl border border-border p-3 text-sm'>
          <p>{pageClarification?.question ?? clarification?.question}</p>
          <div className='flex flex-wrap gap-2'>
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
                className='w-auto'
                value={name}
                onChange={(event) => setName(event.target.value)}
                aria-label='新页面名称'
                placeholder='新页面名称'
                maxLength={80}
                required
              />
              <Input
                className='w-auto'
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
              className='flex gap-2'
              onSubmit={(event) => {
                event.preventDefault();
                const message = answer.trim();
                if (!disabled && message) onResume({ message });
              }}
            >
              <Input
                value={answer}
                onChange={(event) => setAnswer(event.target.value)}
                aria-label='补充说明'
                maxLength={4000}
              />
              <Button type='submit' size='sm' disabled={disabled || !answer.trim()}>
                继续
              </Button>
            </form>
          )}
        </div>
      )}
      {retryable && (
        <Button size='sm' variant='outline' disabled={disabled} onClick={() => onResume()}>
          {run.steps.length ? '继续未完成步骤' : '重试'}
        </Button>
      )}
    </>
  );
};
