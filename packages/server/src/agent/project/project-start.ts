import { nanoid } from 'nanoid';
import { projectContext, PROJECT_CONTEXT_LIMIT } from '../context/project-context';
import type { ProjectAgentRun, ProjectAgentStart } from '@origamix/shared';
import { conflict, invalid, notFound } from '../../errors';
import { type ProjectAgentDependencies, type ProjectExecution } from './project-execution';

export const createProjectStart = (
  { repository, authorize }: ProjectAgentDependencies,
  { reserve, execute }: ProjectExecution,
) => {
  const start = async (body: ProjectAgentStart) => {
    const { projectId, clientRequestId: runId, message } = body;
    const conversationId = body.conversationId ?? runId;
    const matchingRun = (existing: ProjectAgentRun) => {
      if (
        Boolean(existing.planReview) !== Boolean(body.reviewPlan) ||
        existing.message !== message ||
        existing.conversationId !== conversationId
      )
        throw conflict('请求标识已用于其他消息');
      return existing;
    };
    if (!message.trim()) throw invalid('请输入项目问题');
    await authorize(projectId);
    const previous = await repository.get(projectId, runId);
    if (previous) return matchingRun(previous);
    const { task, complete, release } = reserve(projectId, runId);
    try {
      await authorize(projectId);
      const retained = await repository.get(projectId, runId);
      if (retained) {
        release();
        return matchingRun(retained);
      }
      const runs = body.conversationId
        ? await repository.list(projectId, conversationId, {
            completedOnly: true,
            limit: PROJECT_CONTEXT_LIMIT,
          })
        : [];
      if (
        body.conversationId &&
        !runs.length &&
        !(await repository.list(projectId, conversationId, { limit: 1 })).length
      )
        throw notFound('项目对话不存在');
      task.controller.signal.throwIfAborted();
      const createdAt = new Date().toISOString();
      const run: ProjectAgentRun = {
        runId,
        projectId,
        conversationId,
        message,
        status: 'running',
        steps: [],
        ...(body.reviewPlan ? { planReview: { operationId: nanoid() } } : {}),
        createdAt,
        updatedAt: createdAt,
      };
      await repository.insert(run);
      void execute(run, projectContext(runs), task).finally(complete);
      return run;
    } catch (error) {
      release();
      throw error;
    }
  };
  return start;
};
