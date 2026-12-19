import { and, asc, desc, eq, gt, lt, or, inArray, sql, type SQL } from 'drizzle-orm';
import { isProjectAgentRun, type ProjectAgentRun } from '@origamix/shared';
import type { ApplicationDatabase } from '../../database/database';
import { projectAgentRuns } from '../../database/schema';
import { webProjectAgentRuns } from '../../database/mysql-schema';
import type { webQueries } from '../../database/mysql-web';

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

type RunTable = typeof projectAgentRuns | typeof webProjectAgentRuns;
const runScope = (
  table: RunTable,
  projectId: string,
  conversationId: string,
  { before, runIds, completedOnly }: RunPage & { completedOnly?: boolean },
) =>
  and(
    eq(table.projectId, projectId),
    eq(table.conversationId, conversationId),
    before
      ? or(
          lt(table.createdAt, before.createdAt),
          and(eq(table.createdAt, before.createdAt), lt(table.runId, before.runId)),
        )
      : undefined,
    runIds ? inArray(table.runId, runIds) : undefined,
    completedOnly
      ? and(
          eq(table.status, 'completed'),
          sql`json_extract(${table.document}, '$.result') is not null`,
        )
      : undefined,
  );

// The first request supplies the title. Resuming any older run can change recency.
const summaryFields = (table: RunTable, updatedAt: SQL<string>) => ({
  id: sql<string>`${table.conversationId}`.as('conversation_key'),
  position:
    sql<number>`row_number() over (partition by ${table.conversationId} order by ${table.createdAt}, ${table.runId})`.as(
      'position',
    ),
  updatedAt: sql<string>`max(${updatedAt}) over (partition by ${table.conversationId})`.as(
    'updated_at',
  ),
});
const summaryScope = (
  summaries: {
    position: SQL.Aliased<number>;
    updatedAt: SQL.Aliased<string>;
    id: SQL.Aliased<string>;
  },
  after: ConversationPage['after'],
) =>
  and(
    eq(summaries.position, 1),
    after
      ? or(
          lt(summaries.updatedAt, after.updatedAt),
          and(eq(summaries.updatedAt, after.updatedAt), gt(summaries.id, after.id)),
        )
      : undefined,
  );

const read = ({ document }: { document: unknown }): ProjectAgentRun => {
  if (!isProjectAgentRun(document)) throw new Error('项目对话记录格式无效');
  return document;
};

const interrupted = (run: ProjectAgentRun, updatedAt: string): ProjectAgentRun => ({
  ...run,
  status: 'interrupted',
  error: '服务已重启，可继续未完成的步骤',
  updatedAt,
});

const row = (run: ProjectAgentRun) => ({
  projectId: run.projectId,
  runId: run.runId,
  conversationId: run.conversationId,
  status: run.status,
  createdAt: run.createdAt,
  document: run,
});

export const sqliteProjectAgentRepository = (
  database: ApplicationDatabase,
): ProjectAgentRepository => {
  const table = projectAgentRuns;
  const db = database.orm;
  const updatedAt = sql<string>`json_extract(${table.document}, '$.updatedAt')`;
  const finish: ProjectAgentRepository['finish'] = async (run, expected) => {
    const result = db
      .update(table)
      .set(row(run))
      .where(
        and(
          eq(table.projectId, run.projectId),
          eq(table.runId, run.runId),
          eq(table.status, expected.status),
          eq(updatedAt, expected.updatedAt),
        ),
      )
      .run();
    return result.changes > 0;
  };
  return {
    forPage: async (projectId, pageId) => {
      const items = await db
        .select({ document: table.document })
        .from(table)
        .where(
          and(
            eq(table.projectId, projectId),
            sql`exists (select 1 from json_each(${table.document}, '$.steps') s where json_extract(s.value, '$.receipt.pageId') = ${pageId})`,
          ),
        );
      return items.map(read);
    },
    list: async (projectId, conversationId, options = {}) => {
      const items = await db
        .select({ document: table.document })
        .from(table)
        .where(runScope(table, projectId, conversationId, options))
        .orderBy(desc(table.createdAt), desc(table.runId))
        .limit(options.limit ?? 2147483647);
      return items.reverse().map(read);
    },
    listConversations: async (projectId, { after, limit } = {}) => {
      const summaries = db
        .select({
          title: sql<string>`json_extract(${table.document}, '$.message')`.as('title'),
          ...summaryFields(table, updatedAt),
        })
        .from(table)
        .where(eq(table.projectId, projectId))
        .as('summaries');
      return db
        .select({ id: summaries.id, title: summaries.title, updatedAt: summaries.updatedAt })
        .from(summaries)
        .where(summaryScope(summaries, after))
        .orderBy(desc(summaries.updatedAt), asc(summaries.id))
        .limit(limit ?? 2147483647);
    },
    get: async (projectId, runId) => {
      const item = db
        .select()
        .from(table)
        .where(and(eq(table.projectId, projectId), eq(table.runId, runId)))
        .get();
      return item && read(item);
    },
    insert: async (run) => {
      db.insert(table).values(row(run)).run();
    },
    finish,
    recover: async (updatedAt) => {
      for (const item of db.select().from(table).where(eq(table.status, 'running')).all()) {
        const run = read(item);
        await finish(interrupted(run, updatedAt), run);
      }
    },
  };
};

export const mysqlProjectAgentRepository = (
  db: ReturnType<typeof webQueries>,
): ProjectAgentRepository => {
  const table = webProjectAgentRuns;
  const updatedAt = sql<string>`JSON_UNQUOTE(JSON_EXTRACT(${table.document}, '$.updatedAt'))`;
  const finish: ProjectAgentRepository['finish'] = async (run, expected) => {
    const [result] = await db
      .update(table)
      .set(row(run))
      .where(
        and(
          eq(table.projectId, run.projectId),
          eq(table.runId, run.runId),
          eq(table.status, expected.status),
          eq(updatedAt, expected.updatedAt),
        ),
      );
    return result.affectedRows > 0;
  };
  return {
    forPage: async (projectId, pageId) => {
      const items = await db
        .select({ document: table.document })
        .from(table)
        .where(
          and(
            eq(table.projectId, projectId),
            sql`JSON_CONTAINS(${table.document}, JSON_OBJECT('receipt', JSON_OBJECT('pageId', ${pageId})), '$.steps')`,
          ),
        );
      return items.map(read);
    },
    list: async (projectId, conversationId, options = {}) => {
      const items = await db
        .select({ document: table.document })
        .from(table)
        .where(runScope(table, projectId, conversationId, options))
        .orderBy(desc(table.createdAt), desc(table.runId))
        .limit(options.limit ?? 2147483647);
      return items.reverse().map(read);
    },
    listConversations: async (projectId, { after, limit } = {}) => {
      const summaries = db
        .select({
          title: sql<string>`JSON_UNQUOTE(JSON_EXTRACT(${table.document}, '$.message'))`.as(
            'title',
          ),
          ...summaryFields(table, updatedAt),
        })
        .from(table)
        .where(eq(table.projectId, projectId))
        .as('summaries');
      return db
        .select({ id: summaries.id, title: summaries.title, updatedAt: summaries.updatedAt })
        .from(summaries)
        .where(summaryScope(summaries, after))
        .orderBy(desc(summaries.updatedAt), asc(summaries.id))
        .limit(limit ?? 2147483647);
    },
    get: async (projectId, runId) => {
      const [item] = await db
        .select()
        .from(table)
        .where(and(eq(table.projectId, projectId), eq(table.runId, runId)));
      return item && read(item);
    },
    insert: async (run) => {
      await db.insert(table).values(row(run));
    },
    finish,
    recover: async (updatedAt) => {
      const items = await db.select().from(table).where(eq(table.status, 'running'));
      for (const item of items) {
        const run = read(item);
        await finish(interrupted(run, updatedAt), run);
      }
    },
  };
};
