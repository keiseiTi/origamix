import type { ProjectAgentResume, ProjectAgentRun } from '@origamix/shared';
import { conflict, invalid } from '../../errors';
import type { ProjectAgentDependencies } from './project-execution';

type Step = ProjectAgentRun['steps'][number];
type Tools = ProjectAgentDependencies['tools'];

export const skipFailedPage = async (
  run: ProjectAgentRun,
  pending: Step | undefined,
  body: ProjectAgentResume,
  tools: Tools,
): Promise<Step[]> => {
  const { steps } = run;
  const { pageId, newPage, optionId } = body;
  if (
    run.status !== 'failed' ||
    pending?.status !== 'failed' ||
    pending.stepId !== body.skipStepId ||
    !body.expectedUpdatedAt ||
    pageId ||
    newPage ||
    optionId ||
    body.message ||
    !tools ||
    !tools.canRetry(pending) ||
    pending.kind === 'delete_page'
  )
    throw conflict('只能跳过当前失败的页面，请刷新后核对');
  await tools.checkSkip(run, pending);

  // Follow the creation receipt so skipping a page also skips its pending generation.
  const pageTarget = (step: Step) => {
    if (step.action?.kind !== 'run_page_agent') return;
    const { target } = step.action;
    return 'pageId' in target
      ? target.pageId
      : steps.find((item) => item.stepId === target.createdBy)?.receipt?.pageId;
  };
  const skippedPage = pageTarget(pending);

  return steps.map((step) => {
    if (step === pending) return { ...step, status: 'skipped' };
    if (step.status !== 'pending') return step;
    const dependsOnSkipped = step.dependsOn.includes(pending.stepId);
    const samePage = skippedPage && pageTarget(step) === skippedPage;
    if (!dependsOnSkipped && !samePage) return step;
    return { ...step, status: 'skipped', message: '已跳过此页的后续生成步骤' };
  });
};

export const resumeStep = async (
  run: ProjectAgentRun,
  pending: Step,
  body: ProjectAgentResume,
  tools: Tools,
): Promise<Step> => {
  const { submissionId, pageId, optionId, newPage } = body;
  const message = body.message?.trim();
  if (!tools || !tools.canRetry(pending)) throw conflict('页面草稿提交结果尚未确认');
  const next: Step = {
    ...pending,
    status: 'pending',
    message: undefined,
  };
  if (run.status === 'awaiting_clarification' && pending.clarification) {
    if (newPage && !pageId && pending.action?.kind === 'create_page' && newPage.name.trim()) {
      return {
        ...next,
        action: { ...pending.action, page: newPage },
        clarification: undefined,
      };
    }
    if (!pageId || newPage || !pending.clarification.candidatePageIds?.includes(pageId))
      throw invalid('请选择已有页面或填写新页面信息');
    return {
      ...pending,
      status: 'completed',
      receipt: { pageId },
      clarification: undefined,
      message: '使用已有页面',
    };
  }
  if (run.status === 'awaiting_clarification' && pending.receipt?.pageClarification) {
    const { pageClarification, pageRunId } = pending.receipt;
    if (
      !pageRunId ||
      (optionId && !pageClarification.candidates?.some((item) => item.elementId === optionId)) ||
      (!optionId && !message)
    )
      throw invalid('请选择候选元素或提供补充说明');
    return {
      ...next,
      attempt: (pending.attempt ?? 0) + 1,
      response: { submissionId, runId: pageRunId, optionId, message },
    };
  }
  if (pending.errorCode === 'DELETE_CONFIRMATION_RECHECK')
    return { ...next, confirmation: undefined, errorCode: undefined };
  if (await tools.needsNewAttempt(run, pending))
    return { ...next, retryFresh: undefined, attempt: (pending.attempt ?? 0) + 1 };
  return next;
};
