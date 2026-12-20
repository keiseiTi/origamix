import { and, eq, max, sql, type SQL } from 'drizzle-orm';
import { equalJson } from '@origamix/shared';
import { nanoid } from 'nanoid';
import { isProjectAgentRun, type ProjectAgentRun } from '@origamix/shared';
import type { ApplicationDatabase } from '../../database/database';
import { projectKey } from '../../database/identity';
import { messageStatus } from '../../database/status-codecs';
import {
  projectAgentRuns,
  projectAgentSteps,
  conversations,
  messages,
} from '../../database/schema';
import {
  webProjectAgentRuns,
  webProjectAgentSteps,
  webConversations,
  webMessages,
} from '../../database/mysql-schema';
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

type Run = ProjectAgentRun;
type Step = Run['steps'][number];
type Write = Pick<ProjectAgentRepository, 'insert' | 'finish'>;
type RecordRow = {
  project_id: string;
  run_id: string;
  conversation_id: string;
  status: string;
  created_at: string;
  updated_at: string;
  document: unknown;
  prompt: unknown;
  answer: unknown;
  step: unknown;
};
const decode = (data: unknown) => (typeof data === 'string' ? JSON.parse(data) : data);
const content = (text: string) => ({ version: '1', blocks: [{ type: 'text', text }] });
const response = (run: Run) => content(run.result?.text ?? run.error ?? '');
const state = (run: Run) =>
  run.status === 'running'
    ? 'pending'
    : ['failed', 'cancelled', 'interrupted'].includes(run.status)
      ? 'failed'
      : 'completed';
const row = (run: Run) => {
  const {
    projectId,
    runId,
    conversationId,
    status,
    createdAt,
    updatedAt,
    result,
    error,
    clarificationResponse,
    resumeRequests,
  } = run;
  const details = result && { ...result, text: undefined };
  return {
    projectId,
    runId,
    conversationId,
    status,
    createdAt,
    updatedAt,
    document: { error, clarificationResponse, resumeRequests, result: details },
  };
};
const stepRows = (run: Run) =>
  run.steps.map((step, position) => ({
    projectId: run.projectId,
    runId: run.runId,
    stepId: step.stepId,
    position,
    status: step.status,
    pageId: step.receipt?.pageId ?? null,
    pageRunId: step.receipt?.pageRunId ?? null,
    pageConversationId: step.receipt?.pageConversationId ?? null,
    document: step,
  }));

// Apply the history cursor before joining steps. Every read observes one database snapshot.
const repository = (
  web: boolean,
  query: (statement: SQL) => Promise<unknown[]>,
  writes: Write,
): ProjectAgentRepository => {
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
    const runs = new Map<string, Run>();
    for (const item of rows) {
      const key = JSON.stringify([item.project_id, item.run_id]);
      let run = runs.get(key);
      if (!run) {
        if (item.prompt === null || item.answer === null) throw new Error('项目对话消息缺失');
        const metadata = decode(item.document);
        const text = (data: unknown) => {
          const value = decode(data);
          return (web ? value.content : value).blocks[0].text;
        };
        const value = {
          ...metadata,
          projectId: item.project_id,
          runId: item.run_id,
          conversationId: item.conversation_id,
          status: item.status,
          createdAt: item.created_at,
          updatedAt: item.updated_at,
          message: text(item.prompt),
          steps: [],
          ...(metadata.result ? { result: { ...metadata.result, text: text(item.answer) } } : {}),
        };
        run = value as Run;
        runs.set(key, run);
      }
      if (item.step !== null) run.steps.push(decode(item.step) as Step);
    }
    return [...runs.values()].map((run) => {
      if (!isProjectAgentRun(run)) throw new Error('项目对话记录格式无效');
      return run;
    });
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

export const sqliteProjectAgentRepository = (
  database: ApplicationDatabase,
): ProjectAgentRepository => {
  const db = database.orm;
  const runs = projectAgentRuns;
  const steps = projectAgentSteps;
  const write = (run: Run, expected?: Pick<Run, 'status' | 'updatedAt'>) =>
    database.transaction((tx) => {
      const projectId = projectKey(tx, run.projectId);
      const publicId = run.conversationId;
      const { createdAt, updatedAt } = run;
      if (expected) {
        const result = tx
          .update(runs)
          .set(row(run))
          .where(
            and(
              eq(runs.projectId, run.projectId),
              eq(runs.runId, run.runId),
              eq(runs.conversationId, publicId),
              eq(runs.status, expected.status),
              eq(runs.updatedAt, expected.updatedAt),
            ),
          )
          .run();
        if (!result.changes) return false;
      } else tx.insert(runs).values(row(run)).run();
      const scope = and(
        eq(conversations.projectId, projectId),
        eq(conversations.scope, 'project'),
        eq(conversations.publicId, publicId),
      );
      const existing = tx.select().from(conversations).where(scope).get();
      if (expected && !existing) throw new Error('项目会话不存在');
      const conversationId =
        existing?.id ??
        Number(
          tx
            .insert(conversations)
            .values({
              scope: 'project',
              projectId,
              publicId,
              title: run.message,
              createdAt,
              updatedAt,
            })
            .run().lastInsertRowid,
        );
      if (existing && existing.updatedAt < updatedAt)
        tx.update(conversations).set({ updatedAt }).where(scope).run();
      const projectRunId = run.runId;
      const reply = {
        contentJson: JSON.stringify(response(run)),
        status: messageStatus.encode(state(run)),
        updatedAt,
      };
      if (!expected) {
        const sequence =
          (tx
            .select({ n: max(messages.sequence) })
            .from(messages)
            .where(eq(messages.conversationId, conversationId))
            .get()?.n ?? 0) + 1;
        const base = { conversationId, projectRunId, createdAt, updatedAt };
        tx.insert(messages)
          .values([
            {
              ...base,
              sequence,
              role: 'user',
              status: messageStatus.encode('completed'),
              contentJson: JSON.stringify(content(run.message)),
            },
            { ...base, ...reply, sequence: sequence + 1, role: 'assistant' },
          ])
          .run();
      } else {
        const result = tx
          .update(messages)
          .set(reply)
          .where(
            and(
              eq(messages.conversationId, conversationId),
              eq(messages.projectRunId, projectRunId),
              eq(messages.role, 'assistant'),
            ),
          )
          .run();
        if (!result.changes) throw new Error('项目回复不存在');
      }
      const filter = and(eq(steps.projectId, run.projectId), eq(steps.runId, run.runId));
      const previous = tx.select().from(steps).where(filter).all();
      for (const item of stepRows(run)) {
        const old = previous.find((s) => s.stepId === item.stepId);
        if (!old) tx.insert(steps).values(item).run();
        else if (old.position !== item.position || !equalJson(old.document, item.document))
          tx.update(steps)
            .set(item)
            .where(and(filter, eq(steps.stepId, item.stepId)))
            .run();
      }
      for (const old of previous)
        if (!run.steps.some((step) => step.stepId === old.stepId))
          tx.delete(steps)
            .where(and(filter, eq(steps.stepId, old.stepId)))
            .run();
      return true;
    });
  return repository(false, async (statement) => db.all(statement), {
    insert: async (run) => {
      write(run);
    },
    finish: async (run, expected) => write(run, expected),
  });
};

export const mysqlProjectAgentRepository = (
  db: Pick<ReturnType<typeof webQueries>, 'transaction' | 'execute'>,
): ProjectAgentRepository => {
  const runs = webProjectAgentRuns,
    steps = webProjectAgentSteps,
    c = webConversations,
    m = webMessages;
  const write = (run: Run, expected?: Pick<Run, 'status' | 'updatedAt'>) =>
    db.transaction(async (tx) => {
      const {
        projectId,
        conversationId: publicId,
        createdAt,
        updatedAt,
        runId: projectRunId,
      } = run;
      const scope = and(
        eq(c.projectId, projectId),
        eq(c.scope, 'project'),
        eq(c.publicId, publicId),
      );
      const [existing] = await tx.select().from(c).where(scope).for('update');
      if (expected) {
        const [result] = await tx
          .update(runs)
          .set(row(run))
          .where(
            and(
              eq(runs.projectId, projectId),
              eq(runs.runId, projectRunId),
              eq(runs.conversationId, publicId),
              eq(runs.status, expected.status),
              eq(runs.updatedAt, expected.updatedAt),
            ),
          );
        if (!result.affectedRows) return false;
        if (!existing) throw new Error('项目会话不存在');
      } else await tx.insert(runs).values(row(run));
      const conversationId = existing?.id ?? 'project_' + nanoid();
      if (!existing)
        await tx.insert(c).values({
          id: conversationId,
          scope: 'project',
          projectId,
          publicId,
          updatedAt,
          document: { title: run.message, createdAt },
        });
      else if (existing.updatedAt < updatedAt) await tx.update(c).set({ updatedAt }).where(scope);
      const reply = { content: response(run), status: state(run), updatedAt };
      if (!expected) {
        const [last] = await tx
          .select({ n: max(m.sequence) })
          .from(m)
          .where(eq(m.conversationId, conversationId));
        const sequence = (last?.n ?? 0) + 1;
        const base = { conversationId, projectRunId };
        await tx.insert(m).values([
          {
            ...base,
            id: 'message_' + nanoid(),
            sequence,
            role: 'user',
            document: { content: content(run.message), status: 'completed', createdAt, updatedAt },
          },
          {
            ...base,
            id: 'message_' + nanoid(),
            sequence: sequence + 1,
            role: 'assistant',
            document: { ...reply, createdAt },
          },
        ]);
      } else {
        const [result] = await tx
          .update(m)
          .set({ document: { ...reply, createdAt } })
          .where(
            and(
              eq(m.conversationId, conversationId),
              eq(m.projectRunId, projectRunId),
              eq(m.role, 'assistant'),
            ),
          );
        if (!result.affectedRows) throw new Error('项目回复不存在');
      }
      const filter = and(eq(steps.projectId, projectId), eq(steps.runId, projectRunId));
      const previous = await tx.select().from(steps).where(filter);
      for (const item of stepRows(run)) {
        const old = previous.find((s) => s.stepId === item.stepId);
        if (!old) await tx.insert(steps).values(item);
        else if (old.position !== item.position || !equalJson(old.document, item.document))
          await tx
            .update(steps)
            .set(item)
            .where(and(filter, eq(steps.stepId, item.stepId)));
      }
      for (const old of previous)
        if (!run.steps.some((step) => step.stepId === old.stepId))
          await tx.delete(steps).where(and(filter, eq(steps.stepId, old.stepId)));
      return true;
    });
  return repository(true, async (statement) => (await db.execute(statement))[0] as unknown[], {
    insert: async (run) => {
      await write(run);
    },
    finish: write,
  });
};
