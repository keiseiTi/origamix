import { and, eq, gt, inArray, lt, or, sql, isNotNull, type SQL } from 'drizzle-orm';
import type { projectAgentRuns, conversations } from '../../../database/schema';
import type { webProjectAgentRuns, webConversations } from '../../../database/mysql-schema';
import type { ProjectAgentRepository, ConversationPage } from './project-agent-repository';
import type { ProjectAgentRun } from '@origamix/shared';

export const conversationCursor = (
  c: typeof conversations | typeof webConversations,
  after: ConversationPage['after'],
) =>
  after &&
  or(
    lt(c.updatedAt, after.updatedAt),
    and(eq(c.updatedAt, after.updatedAt), gt(c.publicId, after.id)),
  );

export const projectHistoryQueries = (
  runs: typeof projectAgentRuns | typeof webProjectAgentRuns,
  read: (where: SQL, limit?: number) => Promise<ProjectAgentRun[]>,
  finish: ProjectAgentRepository['finish'],
): Pick<ProjectAgentRepository, 'get' | 'list' | 'recover' | 'finish'> => ({
  finish,
  get: async (projectId, runId) =>
    (await read(and(eq(runs.projectId, projectId), eq(runs.runId, runId))!))[0],
  list: async (projectId, conversationId, { before, runIds, completedOnly, limit } = {}) => {
    if (runIds?.length === 0) return [];
    return read(
      and(
        eq(runs.projectId, projectId),
        eq(runs.conversationId, conversationId),
        before &&
          or(
            lt(runs.createdAt, before.createdAt),
            and(eq(runs.createdAt, before.createdAt), lt(runs.runId, before.runId)),
          ),
        runIds && inArray(runs.runId, runIds),
        completedOnly
          ? and(
              eq(runs.status, 'completed'),
              isNotNull(sql`json_extract(${runs.document}, '$.result')`),
            )
          : undefined,
      )!,
      limit,
    );
  },
  recover: async (updatedAt) => {
    for (const run of await read(eq(runs.status, 'running')))
      await finish(
        { ...run, status: 'interrupted', error: '服务已重启，可继续未完成的步骤', updatedAt },
        run,
      );
  },
});
