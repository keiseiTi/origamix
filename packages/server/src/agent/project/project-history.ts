import { notFound } from '../../errors';
import type { ProjectAgentDependencies, ProjectExecution } from './project-execution';
import type { RunPage, ConversationPage } from './persistence/project-agent-repository';

import type { AgentRun } from '@origamix/shared';
import type { AgentRunRecord } from '../persistence/contracts';
import { projectStepKey, parsePageRequestId } from './steps/step-identity';

export const createProjectHistory = (
  { repository, authorize, tools }: ProjectAgentDependencies,
  { activeRunId, persistIfActive }: ProjectExecution,
) => {
  const getRun = async (projectId: string, runId: string) => {
    await authorize(projectId);
    await persistIfActive(projectId, runId);
    const run = await repository.get(projectId, runId);
    if (!run) throw notFound('项目运行记录不存在');
    return tools ? tools.projectReceipts(run) : run;
  };

  return {
    getRun,
    findPageTask: async (child: AgentRunRecord): Promise<AgentRun['projectTask']> => {
      const match = parsePageRequestId(child.clientRequestId);
      if (
        !match ||
        (child.outcome !== 'needs_clarification' &&
          !['failed', 'cancelled', 'interrupted'].includes(child.status))
      )
        return;
      await authorize(child.projectId);
      // Older attempts may belong to a different conversation. Match the stable
      // step identity, never a title, timestamp or just the most recent page.
      const candidates = await repository.listPageStepIds(child.projectId, child.pageId);
      const source = candidates.find(
        ({ runId, stepId }) =>
          projectStepKey({ projectId: child.projectId, runId }, { stepId }) === match.key,
      );
      if (!source) return;
      // Recheck membership and the latest receipt on the full Run. The projection may be stale.
      const run = await repository.get(child.projectId, source.runId);
      if (!run) return;
      const step = run.steps.find(
        (item) =>
          item.kind === 'run_page_agent' &&
          item.receipt?.pageId === child.pageId &&
          item.stepId === source.stepId,
      );
      const receipt = step?.receipt;
      if (
        !step ||
        !receipt?.pageRunId ||
        !receipt.pageConversationId ||
        match.attempt > (step.attempt ?? 0)
      )
        return;
      return {
        runId: run.runId,
        pageRunId: receipt.pageRunId,
        conversationId: receipt.pageConversationId,
        status:
          run.status === 'awaiting_clarification' &&
          step.status === 'awaiting_clarification' &&
          receipt.pageClarification?.componentRequest
            ? 'awaiting_component'
            : step.status === 'completed'
              ? 'completed'
              : run.status === 'running'
                ? 'running'
                : ['failed', 'interrupted', 'cancelled'].includes(run.status) &&
                    tools?.canRetry(step) &&
                    run.steps.find(
                      (item) => item.status !== 'completed' && item.status !== 'skipped',
                    ) === step
                  ? 'retryable'
                  : 'blocked',
      };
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
        const activeId = activeRunId(projectId);
        if (activeId && !runs.some((run) => run.runId === activeId)) {
          const older = await repository.get(projectId, activeId);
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
