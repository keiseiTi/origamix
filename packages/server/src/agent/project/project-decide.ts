import type { ProjectAgentDecision, ProjectAgentRun } from '@origamix/shared';
import { conflict, notFound } from '../../errors';
import {
  nextUpdatedAt,
  type ProjectAgentDependencies,
  type ProjectExecution,
} from './project-execution';

export const createProjectDecide = (
  { repository, authorize }: ProjectAgentDependencies,
  { reserve, execute, checkpoint }: ProjectExecution,
) => {
  const decide = async ({ projectId, runId, operationId, decision }: ProjectAgentDecision) => {
    await authorize(projectId);
    const retained = await repository.get(projectId, runId);
    if (
      (retained?.planReview?.operationId === operationId &&
        retained.planReview.decision === decision) ||
      retained?.steps.some(
        (step) =>
          step.confirmation?.operationId === operationId && step.confirmation.decision === decision,
      )
    )
      return retained;
    const { task, complete, release } = reserve(projectId, runId);
    try {
      const run = await repository.get(projectId, runId);
      if (!run) throw notFound('项目运行记录不存在');
      if (run.planReview?.operationId === operationId) {
        if (run.planReview.decision === decision) {
          release();
          return run;
        }
        if (
          run.planReview.decision ||
          run.status !== 'awaiting_confirmation' ||
          !run.steps.length ||
          run.steps.some((step) => step.status !== 'pending')
        )
          throw conflict('应用计划已变化，请刷新后核对');
        const next: ProjectAgentRun = {
          ...run,
          planReview: { operationId, decision },
          status: decision === 'approve' ? 'running' : 'cancelled',
          updatedAt: nextUpdatedAt(run),
        };
        task.controller.signal.throwIfAborted();
        await checkpoint(next, run);
        if (next.status === 'running') void execute(next, [], task).finally(complete);
        else release();
        return next;
      }
      const step = run.steps.find((item) => item.confirmation?.operationId === operationId);
      const confirmation = step?.confirmation;
      if (!step || !confirmation) throw notFound('删除确认不存在或已失效');
      if (confirmation.decision === decision) {
        release();
        return run;
      }
      if (
        confirmation.decision ||
        run.status !== 'awaiting_confirmation' ||
        step.status !== 'awaiting_confirmation'
      )
        throw conflict('删除确认已处理');
      const expired = decision === 'approve' && Date.parse(confirmation.expiresAt) <= Date.now();
      const next: ProjectAgentRun = {
        ...run,
        status: expired ? 'failed' : decision === 'approve' ? 'running' : 'cancelled',
        steps: run.steps.map((item) =>
          item !== step
            ? item
            : {
                ...step,
                status: expired || decision === 'reject' ? 'failed' : 'pending',
                confirmation: expired ? undefined : { ...confirmation, decision },
                message: expired
                  ? '删除确认已过期，请继续以重新核对目标'
                  : decision === 'reject'
                    ? '已拒绝删除'
                    : undefined,
              },
        ),
        updatedAt: nextUpdatedAt(run),
      };
      task.controller.signal.throwIfAborted();
      await checkpoint(next, run);
      if (next.status === 'running') void execute(next, [], task).finally(complete);
      else release();
      return next;
    } catch (error) {
      release();
      throw error;
    }
  };
  return decide;
};
