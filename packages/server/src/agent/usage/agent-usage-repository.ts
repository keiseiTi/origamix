import { actorKey } from '../../actor';
import { jsonText, mergeJson } from '../../database/mysql-json';
import { and, eq, gte, gt, or, sum, sql, type SQLWrapper } from 'drizzle-orm';
import type { Pool } from 'mysql2/promise';
import type { AgentUsageScope, AgentTokenUsage } from '@origamix/shared';
import type { ApplicationDatabase } from '../../database/database';
import { agentRuns, pages, projects } from '../../database/schema';
import { webQueries } from '../../database/mysql-web';
import { webAgentRuns } from '../../database/mysql-schema';
import { agentRunStatus } from '../../database/status-codecs';

import type { AgentModelUsageMetrics } from '../model/agent-engine';

export type ModelTurn = AgentModelUsageMetrics & {
  requestIndex: number;
  modelRef: string;
  recordedAt: string;
};

export interface ReportedUsage {
  reportedInputTokens: number;
  reportedOutputTokens: number;
  fullyReportedCalls: number;
}

interface UsageRun extends AgentUsageScope, ReportedUsage {
  createdAt: string;
  modelCalls: number;
  interrupted: boolean;
}

export interface AgentUsageRepository {
  record(
    runId: string,
    usage: ReportedUsage,
    modelCalls: number,
    modelTurns?: readonly ModelTurn[],
  ): Promise<void> | void;
  total(scope: AgentUsageScope): Promise<AgentTokenUsage> | AgentTokenUsage;
  list(scope?: AgentUsageScope, earliest?: string): Promise<UsageRun[]> | UsageRun[];
}

const totalOf = (expression: SQLWrapper) =>
  sql<number>`coalesce(${sum(expression)},0)`.mapWith(Number);
const usageTotals = (input: SQLWrapper, output: SQLWrapper, incomplete: SQLWrapper) => ({
  inputTokens: totalOf(input),
  outputTokens: totalOf(output),
  incompleteRuns: totalOf(sql`case when ${incomplete} then 1 else 0 end`),
});

export const desktopAgentUsage = (database: ApplicationDatabase): AgentUsageRepository => ({
  record: (runId, usage, modelCalls, modelTurns) => {
    database.orm
      .update(agentRuns)
      .set({
        ...usage,
        modelCalls,
        ...(modelTurns ? { modelTurnsJson: JSON.stringify(modelTurns) } : {}),
      })
      .where(eq(agentRuns.runId, runId))
      .run();
  },
  total: (scope) =>
    database.orm
      .select(
        usageTotals(
          agentRuns.reportedInputTokens,
          agentRuns.reportedOutputTokens,
          or(
            eq(agentRuns.status, agentRunStatus.encode('interrupted')),
            gt(agentRuns.modelCalls, agentRuns.fullyReportedCalls),
          )!,
        ),
      )
      .from(agentRuns)
      .innerJoin(projects, eq(projects.id, agentRuns.projectId))
      .innerJoin(pages, and(eq(pages.id, agentRuns.pageId), eq(pages.projectId, projects.id)))
      .where(and(eq(projects.projectId, scope.projectId), eq(pages.pageId, scope.pageId)))
      .get()!,
  list: (scope, earliest) =>
    database.orm
      .select({
        projectId: projects.projectId,
        pageId: pages.pageId,
        createdAt: agentRuns.createdAt,
        modelCalls: agentRuns.modelCalls,
        status: agentRuns.status,
        reportedInputTokens: agentRuns.reportedInputTokens,
        reportedOutputTokens: agentRuns.reportedOutputTokens,
        fullyReportedCalls: agentRuns.fullyReportedCalls,
      })
      .from(agentRuns)
      .innerJoin(projects, eq(projects.id, agentRuns.projectId))
      .innerJoin(pages, and(eq(pages.id, agentRuns.pageId), eq(pages.projectId, projects.id)))
      .where(
        and(
          scope ? eq(projects.projectId, scope.projectId) : undefined,
          scope ? eq(pages.pageId, scope.pageId) : undefined,
          earliest ? gte(agentRuns.createdAt, earliest) : undefined,
        ),
      )
      .all()
      .map(({ status, ...row }) => ({
        ...row,
        interrupted: status === agentRunStatus.encode('interrupted'),
      })),
});

export const webAgentUsage = (pool: Pool): AgentUsageRepository => {
  const db = webQueries(pool);
  const createdAt = jsonText(webAgentRuns.document, 'createdAt');
  const numberField = (key: keyof ReportedUsage | 'modelCalls') =>
    sql<number>`coalesce(cast(${jsonText(webAgentRuns.document, key)} as unsigned),0)`.mapWith(
      Number,
    );
  return {
    total: async (scope) => {
      const [row] = await db
        .select(
          usageTotals(
            numberField('reportedInputTokens'),
            numberField('reportedOutputTokens'),
            or(
              eq(webAgentRuns.status, 'interrupted'),
              gt(numberField('modelCalls'), numberField('fullyReportedCalls')),
            )!,
          ),
        )
        .from(webAgentRuns)
        .where(
          and(
            eq(webAgentRuns.actorKey, actorKey()),
            eq(webAgentRuns.projectId, scope.projectId),
            eq(webAgentRuns.pageId, scope.pageId),
          ),
        );
      return row!;
    },
    record: async (runId, usage, modelCalls, modelTurns) => {
      await db
        .update(webAgentRuns)
        .set({ document: mergeJson(webAgentRuns.document, { ...usage, modelCalls, modelTurns }) })
        .where(and(eq(webAgentRuns.actorKey, actorKey()), eq(webAgentRuns.id, runId)));
    },
    list: async (scope, earliest) => {
      const rows = await db
        .select({
          projectId: webAgentRuns.projectId,
          pageId: webAgentRuns.pageId,
          status: webAgentRuns.status,
          createdAt,
          modelCalls: numberField('modelCalls'),
          reportedInputTokens: numberField('reportedInputTokens'),
          reportedOutputTokens: numberField('reportedOutputTokens'),
          fullyReportedCalls: numberField('fullyReportedCalls'),
        })
        .from(webAgentRuns)
        .where(
          and(
            eq(webAgentRuns.actorKey, actorKey()),
            scope ? eq(webAgentRuns.projectId, scope.projectId) : undefined,
            scope ? eq(webAgentRuns.pageId, scope.pageId) : undefined,
            earliest ? gte(createdAt, earliest) : undefined,
          ),
        );
      return rows.map(({ status, ...row }) => ({ ...row, interrupted: status === 'interrupted' }));
    },
  };
};
