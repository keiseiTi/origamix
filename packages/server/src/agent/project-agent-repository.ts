import { and, asc, eq } from 'drizzle-orm';
import { isProjectAgentRun, type ProjectAgentRun } from '@origamix/shared';
import type { ApplicationDatabase } from '../database/database';
import { projectAgentRuns } from '../database/schema';
import { webProjectAgentRuns } from '../database/mysql-schema';
import type { webQueries } from '../database/mysql-web';

export interface ProjectAgentRepository {
  list(projectId: string, conversationId?: string): Promise<ProjectAgentRun[]>;
  get(projectId: string, runId: string): Promise<ProjectAgentRun | undefined>;
  insert(run: ProjectAgentRun): Promise<void>;
  finish(run: ProjectAgentRun, expectedStatus?: ProjectAgentRun['status']): Promise<void>;
  recover(updatedAt: string): Promise<void>;
}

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
  const finish = (run: ProjectAgentRun, expectedStatus: ProjectAgentRun['status'] = 'running') => {
    db.update(table)
      .set(row(run))
      .where(
        and(
          eq(table.projectId, run.projectId),
          eq(table.runId, run.runId),
          eq(table.status, expectedStatus),
        ),
      )
      .run();
  };
  return {
    list: async (projectId, conversationId) =>
      db
        .select()
        .from(table)
        .where(
          and(
            eq(table.projectId, projectId),
            conversationId === undefined ? undefined : eq(table.conversationId, conversationId),
          ),
        )
        .orderBy(asc(table.createdAt), asc(table.runId))
        .all()
        .map(read),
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
    finish: async (run, expectedStatus) => finish(run, expectedStatus),
    recover: async (updatedAt) => {
      for (const item of db.select().from(table).where(eq(table.status, 'running')).all())
        finish(interrupted(read(item), updatedAt));
    },
  };
};

export const mysqlProjectAgentRepository = (
  db: ReturnType<typeof webQueries>,
): ProjectAgentRepository => {
  const table = webProjectAgentRuns;
  const finish = async (
    run: ProjectAgentRun,
    expectedStatus: ProjectAgentRun['status'] = 'running',
  ) => {
    await db
      .update(table)
      .set(row(run))
      .where(
        and(
          eq(table.projectId, run.projectId),
          eq(table.runId, run.runId),
          eq(table.status, expectedStatus),
        ),
      );
  };
  return {
    list: async (projectId, conversationId) => {
      const items = await db
        .select()
        .from(table)
        .where(
          and(
            eq(table.projectId, projectId),
            conversationId === undefined ? undefined : eq(table.conversationId, conversationId),
          ),
        )
        .orderBy(asc(table.createdAt), asc(table.runId));
      return items.map(read);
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
      for (const item of items) await finish(interrupted(read(item), updatedAt));
    },
  };
};
