import { projectContext, PROJECT_CONTEXT_LIMIT } from '../context/project-context';
import { createHash } from 'node:crypto';
import type { ProjectAgentResume, ProjectAgentRun } from '@origamix/shared';
import { conflict, invalid, notFound } from '../../errors';
import {
  nextUpdatedAt,
  type ProjectAgentDependencies,
  type ProjectExecution,
} from './project-execution';

export const createProjectResume = (
  { repository, authorize, tools }: ProjectAgentDependencies,
  { reserve, execute, checkpoint }: ProjectExecution,
) => {
  const resume = async (body: ProjectAgentResume) => {
    const { projectId, runId, submissionId, pageId, optionId, newPage } = body;
    await authorize(projectId);
    const run = await repository.get(projectId, runId);
    if (!run) throw notFound('项目运行记录不存在');
    const hash = createHash('sha256')
      .update(
        JSON.stringify([
          pageId,
          optionId,
          body.message,
          newPage?.name,
          newPage?.slug,
          ...(body.skipStepId || body.expectedUpdatedAt
            ? [body.skipStepId, body.expectedUpdatedAt]
            : []),
          ...(body.expectedPageRunId ? [body.expectedPageRunId] : []),
        ]),
      )
      .digest('hex');
    const retained = run.resumeRequests?.find((entry) => entry.id === submissionId);
    if (retained) {
      if (retained.hash !== hash) throw conflict('继续请求标识已用于其他选择');
      return run;
    }
    if ((run.resumeRequests?.length ?? 0) >= 100) throw conflict('此运行的继续次数已达上限');

    if (run.planReview?.decision === 'reject') throw conflict('应用计划已放弃');
    if (body.expectedUpdatedAt && run.updatedAt !== body.expectedUpdatedAt)
      throw conflict('项目运行已变化，请刷新后重试');
    if (run.steps.some((step) => step.confirmation?.decision === 'reject'))
      throw conflict('该删除请求已拒绝');
    if (!['awaiting_clarification', 'failed', 'interrupted', 'cancelled'].includes(run.status))
      throw conflict('项目运行当前无法继续');
    if (body.expectedPageRunId) {
      const current = run.steps.find(
        (step) => step.status !== 'completed' && step.status !== 'skipped',
      );
      if (
        current?.kind !== 'run_page_agent' ||
        current.receipt?.pageRunId !== body.expectedPageRunId ||
        (run.status === 'awaiting_clarification' &&
          !current.receipt.pageClarification?.componentRequest)
      )
        throw conflict('页面任务已更新，请刷新后查看');
    }
    const { task, complete, release } = reserve(projectId, runId);
    try {
      const previous = await repository.get(projectId, runId);
      const previousRequest = previous?.resumeRequests?.find((entry) => entry.id === submissionId);
      if (previous && previousRequest) {
        if (previousRequest.hash !== hash) throw conflict('继续请求标识已用于其他选择');
        release();
        return previous;
      }
      if (!previous || previous.updatedAt !== run.updatedAt || previous.status !== run.status)
        throw conflict('项目运行已变化，请刷新后重试');
      const next = await prepareResumedRun(run, body, hash, tools);
      const history = projectContext(
        await repository.list(projectId, run.conversationId, {
          completedOnly: true,
          limit: PROJECT_CONTEXT_LIMIT,
        }),
      );
      task.controller.signal.throwIfAborted();
      await checkpoint(next, run);
      void execute(next, history, task).finally(complete);
      return next;
    } catch (error) {
      release();
      throw error;
    }
  };
  return resume;
};

// Decide what may run again only after reservation and a fresh version check.
const prepareResumedRun = async (
  run: ProjectAgentRun,
  body: ProjectAgentResume,
  hash: string,
  tools: ProjectAgentDependencies['tools'],
): Promise<ProjectAgentRun> => {
  const { projectId, submissionId, pageId, optionId, newPage } = body;
  const message = body.message?.trim();
  let steps = run.steps;
  let clarificationResponse = run.clarificationResponse;
  const pending = steps.find((step) => step.status !== 'completed' && step.status !== 'skipped');
  if (body.skipStepId) {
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
    const pageTarget = (step: ProjectAgentRun['steps'][number]) => {
      if (step.action?.kind !== 'run_page_agent') return;
      const { target } = step.action;
      return 'pageId' in target
        ? target.pageId
        : steps.find((item) => item.stepId === target.createdBy)?.receipt?.pageId;
    };
    const skippedPage = pageTarget(pending);
    steps = steps.map((step) =>
      step === pending ||
      (step.status === 'pending' &&
        (step.dependsOn.includes(pending.stepId) ||
          (skippedPage && pageTarget(step) === skippedPage)))
        ? {
            ...step,
            status: 'skipped',
            message: step === pending ? pending.message : '已跳过此页的后续生成步骤',
          }
        : step,
    );
  } else if (run.status === 'awaiting_clarification' && !pending && run.result?.clarification) {
    const candidates = run.result.clarification.candidatePageIds;
    if (!pageId && !message) throw invalid('请选择页面或提供补充说明');
    if (pageId && candidates?.length && !candidates.includes(pageId))
      throw invalid('页面不在候选范围内');
    clarificationResponse = { submissionId, pageId, message };
  } else if (pending) {
    if (!tools || !tools.canRetry(pending)) throw conflict('页面草稿提交结果尚未确认');
    let next: ProjectAgentRun['steps'][number] = {
      ...pending,
      status: 'pending',
      message: undefined,
    };
    if (run.status === 'awaiting_clarification' && pending.clarification) {
      if (newPage && !pageId && pending.action?.kind === 'create_page' && newPage.name.trim()) {
        next = {
          ...next,
          action: { ...pending.action, page: newPage },
          clarification: undefined,
          message: undefined,
        };
      } else {
        if (!pageId || newPage || !pending.clarification.candidatePageIds?.includes(pageId))
          throw invalid('请选择已有页面或填写新页面信息');
        next = {
          ...pending,
          status: 'completed',
          receipt: { pageId },
          clarification: undefined,
          message: '使用已有页面',
        };
      }
    } else if (run.status === 'awaiting_clarification' && pending.receipt?.pageClarification) {
      const { pageClarification, pageRunId } = pending.receipt;
      if (
        !pageRunId ||
        (optionId && !pageClarification.candidates?.some((item) => item.elementId === optionId)) ||
        (!optionId && !message)
      )
        throw invalid('请选择候选元素或提供补充说明');
      next = {
        ...next,
        attempt: (pending.attempt ?? 0) + 1,
        response: { submissionId, runId: pageRunId, optionId, message },
      };
    } else if (pending.errorCode === 'DELETE_CONFIRMATION_RECHECK') {
      next = { ...next, confirmation: undefined, errorCode: undefined };
    } else if (await tools.needsNewAttempt(run, pending)) {
      next = { ...next, retryFresh: undefined, attempt: (pending.attempt ?? 0) + 1 };
    }
    steps = steps.map((step) => (step.stepId === pending.stepId ? next : step));
  }
  if (newPage && !(run.status === 'awaiting_clarification' && pending?.clarification))
    throw invalid('当前步骤不接受新页面信息');
  if (
    pageId &&
    (!tools || !(await tools.getSettings(projectId)).pages.some((page) => page.pageId === pageId))
  )
    throw invalid('页面不存在或不属于项目');
  const next: ProjectAgentRun = {
    ...run,
    status: 'running',
    steps,
    resumeRequests: [...(run.resumeRequests ?? []), { id: submissionId, hash }],
    updatedAt: nextUpdatedAt(run),
  };
  // Keep absent fields consistent with the persisted Run returned on a duplicate submission.
  delete next.error;
  if (!steps.length) delete next.result;
  if (clarificationResponse) next.clarificationResponse = clarificationResponse;
  return next;
};
