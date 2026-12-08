import { and, asc, eq } from 'drizzle-orm';
import { isProjectAssistantRun, type ProjectAssistantRun } from '@origamix/shared';
import type { ApplicationDatabase } from '../database/database';
import { projectAssistantRuns } from '../database/schema';
import { webProjectAssistantRuns } from '../database/mysql-schema';
import type { webQueries } from '../database/mysql-web';

export interface ProjectAssistantRepository {
  list(projectId: string, conversationId?: string): Promise<ProjectAssistantRun[]>;
  get(projectId: string, runId: string): Promise<ProjectAssistantRun | undefined>;
  insert(run: ProjectAssistantRun): Promise<void>;
  finish(run: ProjectAssistantRun, expectedStatus?: ProjectAssistantRun['status']): Promise<void>;
  recover(updatedAt: string): Promise<void>;
}

const read = ({ document }: { document: unknown }): ProjectAssistantRun => {
  if (!isProjectAssistantRun(document)) throw new Error('项目对话记录格式无效');
  return document;
};

const interrupted = (run: ProjectAssistantRun, updatedAt: string): ProjectAssistantRun => ({
  ...run,
  status: 'interrupted',
  error: '服务已重启，可继续未完成的步骤',
  updatedAt,
});

const row = (run: ProjectAssistantRun) => ({
  projectId: run.projectId,
  runId: run.runId,
  conversationId: run.conversationId,
  status: run.status,
  createdAt: run.createdAt,
  document: run,
});

export const sqliteProjectAssistantRepository = (
  database: ApplicationDatabase,
): ProjectAssistantRepository => {
  const table = projectAssistantRuns;
  const db = database.orm;
  const finish = (
    run: ProjectAssistantRun,
    expectedStatus: ProjectAssistantRun['status'] = 'running',
  ) => {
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

export const mysqlProjectAssistantRepository = (
  db: ReturnType<typeof webQueries>,
): ProjectAssistantRepository => {
  const table = webProjectAssistantRuns;
  const finish = async (
    run: ProjectAssistantRun,
    expectedStatus: ProjectAssistantRun['status'] = 'running',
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
