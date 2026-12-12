import { and, eq, gte, sql, type SQLWrapper } from 'drizzle-orm';
import type { Pool } from 'mysql2/promise';
import type { AgentUsageScope, AgentTokenUsage } from '@origamix/shared';
import type { ApplicationDatabase } from '../../database/database';
import { agentRuns, pages, projects } from '../../database/schema';
import { webQueries } from '../../database/mysql-web';
import { webAgentRuns } from '../../database/mysql-schema';
import { agentRunStatus } from '../../database/status-codecs';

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
  record(runId: string, usage: ReportedUsage, modelCalls: number): Promise<void> | void;
  total(scope: AgentUsageScope): Promise<AgentTokenUsage> | AgentTokenUsage;
  list(scope?: AgentUsageScope, earliest?: string): Promise<UsageRun[]> | UsageRun[];
}

const usageTotals = (input: SQLWrapper, output: SQLWrapper, incomplete: SQLWrapper) => ({
  inputTokens: sql<number>`coalesce(sum(${input}), 0)`.mapWith(Number),
  outputTokens: sql<number>`coalesce(sum(${output}), 0)`.mapWith(Number),
  incompleteRuns: sql<number>`coalesce(sum(case when ${incomplete} then 1 else 0 end), 0)`.mapWith(
    Number,
  ),
});

export const desktopAgentUsage = (database: ApplicationDatabase): AgentUsageRepository => ({
  record: (runId, usage, modelCalls) => {
    database.orm
      .update(agentRuns)
      .set({ ...usage, modelCalls })
      .where(eq(agentRuns.runId, runId))
      .run();
  },
  total: (scope) =>
    database.orm
      .select(
        usageTotals(
          agentRuns.reportedInputTokens,
          agentRuns.reportedOutputTokens,
          sql`${agentRuns.status} = ${agentRunStatus.encode('interrupted')} OR ${agentRuns.modelCalls} > ${agentRuns.fullyReportedCalls}`,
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

interface MysqlUsageDocument extends Partial<ReportedUsage> {
  createdAt: string;
  modelCalls: number;
}

export const webAgentUsage = (pool: Pool): AgentUsageRepository => {
  const db = webQueries(pool);
  const createdAt = sql<string>`JSON_UNQUOTE(JSON_EXTRACT(${webAgentRuns.document}, '$.createdAt'))`;
  const numberField = (key: string) =>
    sql`coalesce(cast(json_unquote(json_extract(${webAgentRuns.document}, ${`$.${key}`})) as unsigned), 0)`;
  return {
    total: async (scope) => {
      const [row] = await db
        .select(
          usageTotals(
            numberField('reportedInputTokens'),
            numberField('reportedOutputTokens'),
            sql`${webAgentRuns.status} = 'interrupted' OR ${numberField('modelCalls')} > ${numberField('fullyReportedCalls')}`,
          ),
        )
        .from(webAgentRuns)
        .where(
          and(eq(webAgentRuns.projectId, scope.projectId), eq(webAgentRuns.pageId, scope.pageId)),
        );
      return row!;
    },
    record: async (runId, usage, modelCalls) => {
      const document = JSON.stringify({ ...usage, modelCalls });
      await db
        .update(webAgentRuns)
        .set({ document: sql`JSON_MERGE_PATCH(${webAgentRuns.document}, ${document})` })
        .where(eq(webAgentRuns.id, runId));
    },
    list: async (scope, earliest) => {
      const rows = await db
        .select({
          projectId: webAgentRuns.projectId,
          pageId: webAgentRuns.pageId,
          status: webAgentRuns.status,
          usageDocument: sql<string>`CAST(JSON_OBJECT(
          'createdAt', JSON_EXTRACT(${webAgentRuns.document}, '$.createdAt'),
          'modelCalls', JSON_EXTRACT(${webAgentRuns.document}, '$.modelCalls'),
          'reportedInputTokens', JSON_EXTRACT(${webAgentRuns.document}, '$.reportedInputTokens'),
          'reportedOutputTokens', JSON_EXTRACT(${webAgentRuns.document}, '$.reportedOutputTokens'),
          'fullyReportedCalls', JSON_EXTRACT(${webAgentRuns.document}, '$.fullyReportedCalls')
        ) AS CHAR)`,
        })
        .from(webAgentRuns)
        .where(
          and(
            scope ? eq(webAgentRuns.projectId, scope.projectId) : undefined,
            scope ? eq(webAgentRuns.pageId, scope.pageId) : undefined,
            earliest ? gte(createdAt, earliest) : undefined,
          ),
        );
      return rows.map(({ projectId, pageId, status, usageDocument }) => {
        const document = JSON.parse(usageDocument) as MysqlUsageDocument;
        return {
          projectId,
          pageId,
          interrupted: status === 'interrupted',
          createdAt: document.createdAt,
          modelCalls: document.modelCalls,
          reportedInputTokens: document.reportedInputTokens ?? 0,
          reportedOutputTokens: document.reportedOutputTokens ?? 0,
          fullyReportedCalls: document.fullyReportedCalls ?? 0,
        };
      });
    },
  };
};
