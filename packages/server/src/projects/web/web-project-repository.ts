import { and, eq, inArray, notInArray } from 'drizzle-orm';
import type { Pool, PoolConnection } from 'mysql2/promise';
import {
  webAgentPageSchema,
  webAgentRuns,
  webConversations,
  webMessages,
  webPages,
  webProjects,
  webProjectAgentRuns,
  webProjectAgentSteps,
  webSchemaRecords,
  webToolAudits,
  webVersion,
} from '../../database/mysql-schema';
import { webQueries } from '../../database/mysql-web';
import { terminalStatuses } from '../../agent/persistence/contracts';

export type ProjectRow = typeof webProjects.$inferSelect;
export type PageRow = typeof webPages.$inferSelect;

export class WebProjectRepository {
  private readonly db;
  constructor(connection: Pool | PoolConnection) {
    this.db = webQueries(connection);
  }

  async lockAgentAdmission(): Promise<void> {
    await this.db
      .select({ id: webVersion.id })
      .from(webVersion)
      .where(eq(webVersion.id, 1))
      .for('update');
  }

  async assertNoActiveRuns(projectId: string, pageId?: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: webAgentRuns.id })
      .from(webAgentRuns)
      .where(
        and(
          eq(webAgentRuns.projectId, projectId),
          pageId ? eq(webAgentRuns.pageId, pageId) : undefined,
          notInArray(webAgentRuns.status, [...terminalStatuses]),
        ),
      )
      .limit(1)
      .for('update');
    return rows.length === 0;
  }

  async deleteAgentRecords(projectId: string, pageId?: string): Promise<void> {
    const runScope = and(
      eq(webAgentRuns.projectId, projectId),
      pageId ? eq(webAgentRuns.pageId, pageId) : undefined,
    );
    const conversationScope = and(
      eq(webConversations.projectId, projectId),
      pageId ? eq(webConversations.pageId, pageId) : undefined,
    );
    await this.db
      .delete(webToolAudits)
      .where(
        inArray(
          webToolAudits.runId,
          this.db.select({ id: webAgentRuns.id }).from(webAgentRuns).where(runScope),
        ),
      );
    await this.db
      .delete(webMessages)
      .where(
        inArray(
          webMessages.conversationId,
          this.db
            .select({ id: webConversations.id })
            .from(webConversations)
            .where(conversationScope),
        ),
      );
    await this.db
      .delete(webAgentPageSchema)
      .where(
        inArray(
          webAgentPageSchema.runId,
          this.db.select({ id: webAgentRuns.id }).from(webAgentRuns).where(runScope),
        ),
      );
    await this.db.delete(webAgentRuns).where(runScope);
    await this.db.delete(webConversations).where(conversationScope);
  }

  async lockProject(id: string): Promise<ProjectRow | undefined> {
    const [row] = await this.db
      .select()
      .from(webProjects)
      .where(eq(webProjects.id, id))
      .for('update');
    return row;
  }

  async listProjects(): Promise<ProjectRow[]> {
    return this.db.select().from(webProjects).orderBy(webProjects.created_at, webProjects.id);
  }

  async hasPage(projectId: string, pageId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: webPages.id })
      .from(webPages)
      .innerJoin(webProjects, eq(webProjects.id, webPages.project_id))
      .where(and(eq(webPages.project_id, projectId), eq(webPages.id, pageId)))
      .limit(1);
    return Boolean(row);
  }

  async listPages(projectId?: string): Promise<PageRow[]> {
    return this.db
      .select()
      .from(webPages)
      .where(projectId ? eq(webPages.project_id, projectId) : undefined)
      .orderBy(webPages.created_at, webPages.id);
  }

  insertProject(row: ProjectRow) {
    return this.db.insert(webProjects).values(row);
  }

  writeConfiguration(projectId: string, document: ProjectRow['configuration']) {
    return this.db
      .update(webProjects)
      .set({ configuration: document })
      .where(eq(webProjects.id, projectId));
  }

  insertPage(row: PageRow) {
    return this.db.insert(webPages).values(row);
  }

  async updatePageName(page: PageRow, name: string): Promise<PageRow> {
    const updated_at = new Date().toISOString();
    await this.db
      .update(webPages)
      .set({ name, updated_at })
      .where(and(eq(webPages.project_id, page.project_id), eq(webPages.id, page.id)));
    return { ...page, name, updated_at };
  }

  deletePage(projectId: string, pageId: string) {
    return this.db
      .delete(webPages)
      .where(and(eq(webPages.project_id, projectId), eq(webPages.id, pageId)));
  }

  /** Caller owns the project lock and transaction. */
  async deleteProject(projectId: string): Promise<void> {
    await this.db.delete(webProjectAgentSteps).where(eq(webProjectAgentSteps.projectId, projectId));
    await this.db.delete(webProjectAgentRuns).where(eq(webProjectAgentRuns.projectId, projectId));
    await this.db.delete(webSchemaRecords).where(eq(webSchemaRecords.projectId, projectId));
    await this.db.delete(webPages).where(eq(webPages.project_id, projectId));
    await this.db.delete(webProjects).where(eq(webProjects.id, projectId));
  }
}
