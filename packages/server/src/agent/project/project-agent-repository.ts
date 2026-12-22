import { and, sql, type SQL } from 'drizzle-orm';
import type { ProjectAgentRun } from '@origamix/shared';
import { decodeRuns, type RecordRow } from './project-run-codec';

export interface RunPage {
  limit?: number;
  before?: Pick<ProjectAgentRun, 'createdAt' | 'runId'>;
  runIds?: string[];
}
interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
}
export interface ConversationPage {
  limit?: number;
  after?: Pick<ConversationSummary, 'updatedAt' | 'id'>;
}
export interface ProjectAgentRepository {
  list(
    projectId: string,
    conversationId: string,
    options?: RunPage & { completedOnly?: boolean },
  ): Promise<ProjectAgentRun[]>;
  forPage(projectId: string, pageId: string): Promise<ProjectAgentRun[]>;
  listConversations(projectId: string, options?: ConversationPage): Promise<ConversationSummary[]>;
  get(projectId: string, runId: string): Promise<ProjectAgentRun | undefined>;
  insert(run: ProjectAgentRun): Promise<void>;
  finish(
    run: ProjectAgentRun,
    expected: Pick<ProjectAgentRun, 'status' | 'updatedAt'>,
  ): Promise<boolean>;
  recover(updatedAt: string): Promise<void>;
}

type Write = Pick<ProjectAgentRepository, 'insert' | 'finish'>;
// Apply the history cursor before joining steps. Every read observes one database snapshot.
export const createProjectAgentRepository = (
  dialect: 'sqlite' | 'mysql',
  query: (statement: SQL) => Promise<unknown[]>,
  writes: Write,
): ProjectAgentRepository => {
  const web = dialect === 'mysql';
  const owner = web
    ? sql`r.project_id`
    : sql`(select id from projects where project_id=r.project_id)`;
  const prompt = web ? sql`u.document` : sql`u.content_json`;
  const answer = web ? sql`a.document` : sql`a.content_json`;
  const read = async (where: SQL, limit = 2147483647) => {
    const rows =
      (await query(sql`SELECT r.*, ${prompt} AS prompt, ${answer} AS answer, s.document AS step
 FROM (SELECT * FROM project_agent_runs WHERE ${where} ORDER BY created_at DESC,run_id DESC LIMIT ${limit}) r
 JOIN agent_conversations c ON c.project_id=${owner} AND c.public_id=r.conversation_id AND c.scope='project'
 LEFT JOIN agent_messages u ON u.conversation_id=c.id AND u.project_run_id=r.run_id AND u.role='user'
 LEFT JOIN agent_messages a ON a.conversation_id=c.id AND a.project_run_id=r.run_id AND a.role='assistant'
 LEFT JOIN project_agent_steps s ON s.project_id=r.project_id AND s.run_id=r.run_id
 ORDER BY r.created_at,r.run_id,s.position`)) as RecordRow[];
    return decodeRuns(rows, web);
  };
  return {
    ...writes,
    list: async (projectId, conversationId, { before, runIds, completedOnly, limit } = {}) => {
      if (runIds?.length === 0) return [];
      return read(
        and(
          sql`project_id=${projectId} AND conversation_id=${conversationId}`,
          before ? sql`(created_at,run_id)<(${before.createdAt},${before.runId})` : undefined,
          runIds
            ? sql`run_id IN (${sql.join(
                runIds.map((id) => sql`${id}`),
                sql`,`,
              )})`
            : undefined,
          completedOnly
            ? sql`status='completed' AND json_extract(document,'$.result') IS NOT NULL`
            : undefined,
        )!,
        limit,
      );
    },
    get: async (projectId, runId) =>
      (await read(sql`project_id=${projectId} AND run_id=${runId}`))[0],
    forPage: (projectId, pageId) =>
      read(
        sql`project_id=${projectId} AND run_id IN (SELECT run_id FROM project_agent_steps WHERE project_id=${projectId} AND page_id=${pageId})`,
      ),
    listConversations: async (projectId, { after, limit = 2147483647 } = {}) => {
      const title = web ? sql`JSON_UNQUOTE(JSON_EXTRACT(c.document,'$.title'))` : sql`c.title`;
      return (await query(sql`SELECT c.public_id AS id, ${title} AS title, c.updated_at AS updatedAt FROM agent_conversations c
 WHERE c.project_id=${web ? sql`${projectId}` : sql`(select id from projects where project_id=${projectId})`} AND c.scope='project' ${after ? sql`AND (c.updated_at<${after.updatedAt} OR (c.updated_at=${after.updatedAt} AND c.public_id>${after.id}))` : sql``}
 ORDER BY c.updated_at DESC,c.public_id ASC LIMIT ${limit}`)) as ConversationSummary[];
    },
    recover: async (updatedAt) => {
      for (const run of await read(sql`status='running'`))
        await writes.finish(
          { ...run, status: 'interrupted', error: '服务已重启，可继续未完成的步骤', updatedAt },
          run,
        );
    },
  };
};
