import { actorKey } from '../../actor';
import { jsonText, mergeJson } from '../../database/mysql-json';
import { and, eq, inArray, notInArray, or, sql, type SQL } from 'drizzle-orm';
import type { Pool, PoolConnection } from 'mysql2/promise';
import {
  webAgentPageSchema,
  webAgentRuns,
  webToolAudits,
  webSchemaRecords,
} from '../../database/mysql-schema';
import { webQueries } from '../../database/mysql-web';
import {
  terminalStatuses,
  type AgentRunRecord,
  type PageAgentActivity,
  type AgentRunStore,
} from './contracts';
import type { ToolAuditEvent } from '../tools/registry';

const activeStatus = notInArray(webAgentRuns.status, [...terminalStatuses]);

export class WebAgentRunRepository implements AgentRunStore {
  private readonly db;
  constructor(connection: Pool | PoolConnection) {
    this.db = webQueries(connection);
  }

  async loadWorkspace(runId: string) {
    return (
      await this.db
        .select()
        .from(webAgentPageSchema)
        .where(
          and(eq(webAgentPageSchema.actorKey, actorKey()), eq(webAgentPageSchema.runId, runId)),
        )
    )[0]?.document;
  }
  async saveWorkspace(runId: string, document: string) {
    await this.db
      .insert(webAgentPageSchema)
      .values({ runId, document, actorKey: actorKey() })
      .onDuplicateKeyUpdate({ set: { document } });
  }
  async removeWorkspace(runId: string) {
    await this.db
      .delete(webAgentPageSchema)
      .where(and(eq(webAgentPageSchema.actorKey, actorKey()), eq(webAgentPageSchema.runId, runId)));
  }
  private async read(condition?: SQL): Promise<AgentRunRecord[]> {
    const rows = await this.db
      .select({ document: webAgentRuns.document })
      .from(webAgentRuns)
      .where(condition);
    return rows.map(({ document }) => document as AgentRunRecord);
  }

  get = async (id: string) =>
    (await this.read(and(eq(webAgentRuns.actorKey, actorKey()), eq(webAgentRuns.id, id))))[0];

  findByClientRequest = async (projectId: string, pageId: string | undefined, requestId: string) =>
    (
      await this.read(
        and(
          eq(webAgentRuns.projectId, projectId),
          eq(webAgentRuns.pageId, pageId ?? ''),
          eq(webAgentRuns.actorKey, actorKey()),
          eq(webAgentRuns.clientRequestId, requestId),
        ),
      )
    )[0];

  listActive = () => this.read(activeStatus);
  listRecoverable = () =>
    this.read(
      and(
        eq(webAgentRuns.actorKey, actorKey()),
        or(
          activeStatus,
          and(
            eq(webAgentRuns.status, 'failed'),
            eq(jsonText(webAgentRuns.document, 'errorCode'), 'WORKING_COMMIT_UNCONFIRMED'),
          ),
        ),
      ),
    );

  async pageActivity(projectId: string, pageId: string): Promise<PageAgentActivity> {
    // Keep Run and conversation identifiers scoped to the current actor. Only
    // the busy bit and the durable Working version are shared between editors.
    const records = webSchemaRecords;
    const working = this.db
      .select({
        version: jsonText(records.document, 'workingVersion'),
      })
      .from(records)
      .where(
        and(
          eq(records.projectId, projectId),
          eq(records.pageId, pageId),
          eq(records.kind, 'working'),
          eq(records.recordId, ''),
        ),
      );
    const mine = eq(webAgentRuns.actorKey, actorKey());
    const ownActive = and(mine, activeStatus);
    const [row] = await this.db
      .select({
        sharedVersion: sql<string | null>`${working}`,
        busy: sql<number>`MAX(CASE WHEN ${activeStatus} AND NOT (${mine}) THEN 1 ELSE 0 END)`,
        runId: sql<string | null>`MAX(CASE WHEN ${ownActive} THEN ${webAgentRuns.id} END)`,
        conversationId: sql<
          string | null
        >`MAX(CASE WHEN ${ownActive} THEN ${jsonText(webAgentRuns.document, 'conversationId')} END)`,
        workingVersion: sql<
          string | number | null
        >`MAX(CASE WHEN ${mine} THEN CAST(${jsonText(webAgentRuns.document, 'resultWorkingVersion')} AS UNSIGNED) END)`,
      })
      .from(webAgentRuns)
      .where(and(eq(webAgentRuns.projectId, projectId), eq(webAgentRuns.pageId, pageId)));
    return {
      collaboratorActive: Number(row?.busy) === 1,
      sharedWorkingVersion: row?.sharedVersion ? Number(row.sharedVersion) : undefined,
      activeRun:
        row?.runId && row.conversationId
          ? { runId: row.runId, conversationId: row.conversationId }
          : null,
      committedWorkingVersion: row?.workingVersion == null ? null : Number(row.workingVersion),
    };
  }

  async create(run: AgentRunRecord): Promise<void> {
    await this.db.insert(webAgentRuns).values({
      id: run.id,
      actorKey: actorKey(),
      projectId: run.projectId,
      pageId: run.pageId,
      clientRequestId: run.clientRequestId,
      status: run.status,
      document: run,
    });
  }

  async updateStatus(...[id, expected, patch]: Parameters<AgentRunStore['updateStatus']>) {
    if (!expected.length) return false;
    const document = { errorCode: null, errorMessage: null, ...patch };
    const [result] = await this.db
      .update(webAgentRuns)
      .set({
        status: patch.status,
        document: mergeJson(webAgentRuns.document, document),
      })
      .where(
        and(
          eq(webAgentRuns.actorKey, actorKey()),
          eq(webAgentRuns.id, id),
          inArray(webAgentRuns.status, expected),
        ),
      );
    return result.affectedRows > 0;
  }

  async updateMetrics(...[id, metrics]: Parameters<AgentRunStore['updateMetrics']>) {
    const document = { ...metrics, updatedAt: new Date().toISOString() };
    const [result] = await this.db
      .update(webAgentRuns)
      .set({ document: mergeJson(webAgentRuns.document, document) })
      .where(and(eq(webAgentRuns.actorKey, actorKey()), eq(webAgentRuns.id, id)));
    return result.affectedRows > 0;
  }

  async appendAudit(event: ToolAuditEvent): Promise<void> {
    await this.db.insert(webToolAudits).values({ runId: event.runId, document: event });
  }
}
