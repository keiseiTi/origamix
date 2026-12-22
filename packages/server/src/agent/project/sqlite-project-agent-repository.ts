import { alias } from 'drizzle-orm/sqlite-core';
import { conversationCursor, projectHistoryQueries } from './project-history-queries';
import { and, eq, max, desc, inArray, isNotNull, type SQL } from 'drizzle-orm';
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
import type { ApplicationDatabase } from '../../database/database';
import { projectKey } from '../../database/identity';
import { messageStatus } from '../../database/status-codecs';
import {
  projects,
  projectAgentRuns,
  projectAgentSteps,
  conversations,
  messages,
} from '../../database/schema';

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
          .set(runRow(run))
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
      } else tx.insert(runs).values(runRow(run)).run();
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
        contentJson: JSON.stringify(responseContent(run)),
        status: messageStatus.encode(responseState(run)),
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
              contentJson: JSON.stringify(messageContent(run.message)),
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
      const { changes, removed } = stepChanges(run, previous);
      for (const { item, insert } of changes) {
        if (insert) tx.insert(steps).values(item).run();
        else
          tx.update(steps)
            .set(item)
            .where(and(filter, eq(steps.stepId, item.stepId)))
            .run();
      }
      for (const stepId of removed)
        tx.delete(steps)
          .where(and(filter, eq(steps.stepId, stepId)))
          .run();
      return true;
    });
  const c = conversations,
    m = messages;
  const prompt = alias(m, 'prompt'),
    answer = alias(m, 'answer');
  // Limit runs before expanding their steps, in a single snapshot.
  const read = async (where: SQL, limit = 2147483647) => {
    const r = db
      .select()
      .from(runs)
      .where(where)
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
        prompt: prompt.contentJson,
        answer: answer.contentJson,
        step: steps.document,
      })
      .from(r)
      .innerJoin(projects, eq(projects.projectId, r.projectId))
      .innerJoin(
        c,
        and(eq(c.projectId, projects.id), eq(c.publicId, r.conversationId), eq(c.scope, 'project')),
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
      .leftJoin(steps, and(eq(steps.projectId, r.projectId), eq(steps.runId, r.runId)))
      .orderBy(r.createdAt, r.runId, steps.position);
    return decodeRuns(rows);
  };
  return {
    ...projectHistoryQueries(runs, read, async (run, expected) => write(run, expected)),
    insert: async (run) => {
      await write(run);
    },
    forPage: (projectId, pageId) =>
      read(
        and(
          eq(runs.projectId, projectId),
          inArray(
            runs.runId,
            db
              .select({ id: steps.runId })
              .from(steps)
              .where(and(eq(steps.projectId, projectId), eq(steps.pageId, pageId))),
          ),
        )!,
      ),
    listConversations: async (projectId, { after, limit = 2147483647 } = {}) => {
      const rows = await db
        .select({ id: c.publicId, title: c.title, updatedAt: c.updatedAt })
        .from(c)
        .innerJoin(projects, eq(projects.id, c.projectId))
        .where(
          and(
            eq(projects.projectId, projectId),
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
