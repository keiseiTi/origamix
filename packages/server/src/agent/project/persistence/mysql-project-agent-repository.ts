import type { Pool, PoolConnection } from 'mysql2/promise';
import type { WebProjectService } from '../../../projects/web/web-project-service';
import { actorKey } from '../../../actor';
import { jsonText, jsonValue } from '../../../database/mysql-json';
import { alias } from 'drizzle-orm/mysql-core';
import { conversationCursor, projectHistoryQueries } from './project-history-queries';
import { and, eq, max, desc, isNotNull, type SQL } from 'drizzle-orm';
import type { ProjectAgentRun as Run } from '@origamix/shared';
import type { ProjectAgentRepository } from './project-agent-repository';
import {
  decodeRuns,
  messageContent,
  responseContent,
  responseState,
  runRow,
  stepChanges,
} from './project-run-codec';
import { nanoid } from 'nanoid';
import {
  webProjectAgentRuns,
  webProjectAgentSteps,
  webConversations,
  webMessages,
} from '../../../database/mysql-schema';
import { webQueries, inWebTransaction } from '../../../database/mysql-web';

export const mysqlProjectAgentRepository = (
  pool: Pool,
  projects: Pick<WebProjectService, 'withAgentWrite'>,
): ProjectAgentRepository => {
  const db = webQueries(pool);
  const runs = webProjectAgentRuns,
    steps = webProjectAgentSteps,
    c = webConversations,
    m = webMessages;
  const write = (run: Run, expected?: Pick<Run, 'status' | 'updatedAt'>) => {
    const persist = async (connection: PoolConnection) => {
      const tx = webQueries(connection);
      const {
        projectId,
        conversationId: publicId,
        createdAt,
        updatedAt,
        runId: projectRunId,
      } = run;
      const scope = and(
        eq(c.actorKey, actorKey()),
        eq(c.projectId, projectId),
        eq(c.scope, 'project'),
        eq(c.publicId, publicId),
      );
      const [existing] = await tx.select().from(c).where(scope).for('update');
      if (expected) {
        const [result] = await tx
          .update(runs)
          .set(runRow(run))
          .where(
            and(
              eq(runs.actorKey, actorKey()),
              eq(runs.projectId, projectId),
              eq(runs.runId, projectRunId),
              eq(runs.conversationId, publicId),
              eq(runs.status, expected.status),
              eq(runs.updatedAt, expected.updatedAt),
            ),
          );
        if (!result.affectedRows) return false;
        if (!existing) throw new Error('项目会话不存在');
      } else await tx.insert(runs).values({ ...runRow(run), actorKey: actorKey() });
      const conversationId = existing?.id ?? 'project_' + nanoid();
      if (!existing)
        await tx.insert(c).values({
          id: conversationId,
          actorKey: actorKey(),
          scope: 'project',
          projectId,
          publicId,
          updatedAt,
          document: { title: run.message, createdAt },
        });
      else if (existing.updatedAt < updatedAt) await tx.update(c).set({ updatedAt }).where(scope);
      const reply = { content: responseContent(run), status: responseState(run), updatedAt };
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
            document: {
              content: messageContent(run.message),
              status: 'completed',
              createdAt,
              updatedAt,
            },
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
      const filter = and(
        eq(steps.actorKey, actorKey()),
        eq(steps.projectId, projectId),
        eq(steps.runId, projectRunId),
      );
      const previous = await tx.select().from(steps).where(filter);
      const { changes, removed } = stepChanges(run, previous);
      for (const { item, insert } of changes) {
        if (insert) await tx.insert(steps).values({ ...item, actorKey: actorKey() });
        else
          await tx
            .update(steps)
            .set(item)
            .where(and(filter, eq(steps.stepId, item.stepId)));
      }
      for (const stepId of removed)
        await tx.delete(steps).where(and(filter, eq(steps.stepId, stepId)));
      return true;
    };
    // Recheck admission and execution under lock. Terminal settlement must survive revocation.
    return !expected || run.status === 'running'
      ? projects.withAgentWrite(run.projectId, persist)
      : inWebTransaction(pool, persist);
  };

  const prompt = alias(m, 'prompt'),
    answer = alias(m, 'answer');
  // Limit runs before expanding their steps, in a single snapshot.
  const read = async (where: SQL, limit = 2147483647) => {
    const r = db
      .select()
      .from(runs)
      .where(and(eq(runs.actorKey, actorKey()), where))
      .orderBy(desc(runs.createdAt), desc(runs.runId))
      .limit(limit)
      .as('r');
    const rows = await db
      .select({
        projectId: r.projectId,
        runId: r.runId,
        conversationId: r.conversationId,
        status: r.status,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        document: r.document,
        prompt: jsonValue(prompt.document, 'content'),
        answer: jsonValue(answer.document, 'content'),
        step: steps.document,
      })
      .from(r)
      .innerJoin(
        c,
        and(
          eq(c.actorKey, r.actorKey),
          eq(c.projectId, r.projectId),
          eq(c.publicId, r.conversationId),
          eq(c.scope, 'project'),
        ),
      )
      .leftJoin(
        prompt,
        and(
          eq(prompt.conversationId, c.id),
          eq(prompt.projectRunId, r.runId),
          eq(prompt.role, 'user'),
        ),
      )
      .leftJoin(
        answer,
        and(
          eq(answer.conversationId, c.id),
          eq(answer.projectRunId, r.runId),
          eq(answer.role, 'assistant'),
        ),
      )
      .leftJoin(
        steps,
        and(
          eq(steps.actorKey, r.actorKey),
          eq(steps.projectId, r.projectId),
          eq(steps.runId, r.runId),
        ),
      )
      .orderBy(r.createdAt, r.runId, steps.position);
    return decodeRuns(rows);
  };
  return {
    ...projectHistoryQueries(runs, read, write),
    insert: async (run) => {
      await write(run);
    },
    listPageStepIds: async (projectId, pageId) =>
      db
        .select({ runId: steps.runId, stepId: steps.stepId })
        .from(steps)
        .where(
          and(
            eq(steps.actorKey, actorKey()),
            eq(steps.projectId, projectId),
            eq(steps.pageId, pageId),
          ),
        ),
    listConversations: async (projectId, { after, limit = 2147483647 } = {}) => {
      const rows = await db
        .select({ id: c.publicId, title: jsonText(c.document, 'title'), updatedAt: c.updatedAt })
        .from(c)
        .where(
          and(
            eq(c.actorKey, actorKey()),
            eq(c.projectId, projectId),
            eq(c.scope, 'project'),
            isNotNull(c.publicId),
            conversationCursor(c, after),
          ),
        )
        .orderBy(desc(c.updatedAt), c.publicId)
        .limit(limit);
      return rows.map((row) => ({ ...row, id: row.id! }));
    },
  };
};
