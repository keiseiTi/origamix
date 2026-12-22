import { and, eq, max } from 'drizzle-orm';
import type { ProjectAgentRun as Run } from '@origamix/shared';
import {
  createProjectAgentRepository,
  type ProjectAgentRepository,
} from './project-agent-repository';
import {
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
} from '../../database/mysql-schema';
import type { webQueries } from '../../database/mysql-web';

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
          .set(runRow(run))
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
      } else await tx.insert(runs).values(runRow(run));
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
      const filter = and(eq(steps.projectId, projectId), eq(steps.runId, projectRunId));
      const previous = await tx.select().from(steps).where(filter);
      const { changes, removed } = stepChanges(run, previous);
      for (const { item, insert } of changes) {
        if (insert) await tx.insert(steps).values(item);
        else
          await tx
            .update(steps)
            .set(item)
            .where(and(filter, eq(steps.stepId, item.stepId)));
      }
      for (const stepId of removed)
        await tx.delete(steps).where(and(filter, eq(steps.stepId, stepId)));
      return true;
    });
  return createProjectAgentRepository(
    'mysql',
    async (statement) => (await db.execute(statement))[0] as unknown[],
    {
      insert: async (run) => {
        await write(run);
      },
      finish: write,
    },
  );
};
