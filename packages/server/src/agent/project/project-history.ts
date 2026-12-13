import { notFound } from '../../errors';
import type { ProjectAgentDependencies, ProjectExecution } from './project-execution';
import type { RunPage, ConversationPage } from './project-agent-repository';

export const createProjectHistory = (
  { repository, authorize, tools }: ProjectAgentDependencies,
  { active, persistOutcome }: ProjectExecution,
) => {
  const getRun = async (projectId: string, runId: string) => {
    await authorize(projectId);
    const task = active.get(projectId);
    if (task?.runId === runId) await persistOutcome(task);
    const run = await repository.get(projectId, runId);
    if (!run) throw notFound('项目运行记录不存在');
    return tools ? tools.projectReceipts(run) : run;
  };

  return {
    getRun,
    listProjectRuns: async (projectId: string, before?: RunPage['before']) => {
      await authorize(projectId);
      const runs = await repository.list(projectId, undefined, { limit: 21, before });
      return tools ? tools.projectRunReceipts(runs) : runs;
    },
    getConversation: async (
      projectId: string,
      conversationId: string,
      options: RunPage & { includeRunning?: boolean } = {},
    ) => {
      await authorize(projectId);
      const runs = await repository.list(projectId, conversationId, options);
      if (!runs.length && !options.before && !options.runIds) throw notFound('项目对话不存在');
      // Resuming a historical Run changes updatedAt but not its position in history.
      if (
        options.includeRunning &&
        !options.before &&
        !options.runIds &&
        runs.length === options.limit
      ) {
        const task = active.get(projectId);
        if (task && !runs.some((run) => run.runId === task.runId)) {
          const older = await repository.get(projectId, task.runId);
          if (older?.conversationId === conversationId && older.status === 'running')
            runs.unshift(older);
        }
      }
      return tools ? tools.projectRunReceipts(runs) : runs;
    },
    listConversations: async (projectId: string, options: ConversationPage = {}) => {
      await authorize(projectId);
      return repository.listConversations(projectId, options);
    },
  };
};
