import { notFound } from '../../errors';
import type { ProjectAgentDependencies, ProjectExecution } from './project-execution';
import type { RunPage, ConversationPage } from './project-agent-repository';

import type { AgentRun } from '@origamix/shared';
import type { AgentRunRecord } from '../persistence/contracts';
import { projectStepKey } from './project-agent-tools';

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
    findPageTask: async (child: AgentRunRecord): Promise<AgentRun['projectTask']> => {
      const match = /^project_([a-f0-9]{32})_(\d+)$/.exec(child.clientRequestId);
      if (!match || !['failed', 'cancelled', 'interrupted'].includes(child.status)) return;
      await authorize(child.projectId);
      // Older attempts may belong to a different conversation. Match the stable
      // step identity, never a title, timestamp or just the most recent page.
      for (const run of await repository.forPage(child.projectId, child.pageId)) {
        const step = run.steps.find(
          (item) =>
            item.kind === 'run_page_agent' &&
            item.receipt?.pageId === child.pageId &&
            projectStepKey(run, item) === match[1],
        );
        const receipt = step?.receipt;
        if (
          !step ||
          !receipt?.pageRunId ||
          !receipt.pageConversationId ||
          Number(match[2]) > (step.attempt ?? 0)
        )
          continue;
        return {
          runId: run.runId,
          pageRunId: receipt.pageRunId,
          conversationId: receipt.pageConversationId,
          status:
            step.status === 'completed'
              ? 'completed'
              : run.status === 'running'
                ? 'running'
                : ['failed', 'interrupted', 'cancelled'].includes(run.status) &&
                    tools?.canRetry(step) &&
                    run.steps.find((item) => item.status !== 'completed') === step
                  ? 'retryable'
                  : 'blocked',
        };
      }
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
