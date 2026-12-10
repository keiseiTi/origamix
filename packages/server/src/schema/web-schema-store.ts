import { and, desc, eq, gte, sql } from 'drizzle-orm';
import type { PoolConnection } from 'mysql2/promise';
import { webSchemaRecords } from '../database/mysql-schema';
import { webQueries } from '../database/mysql-web';
import { notFound } from '../errors';
import type {
  WorkingSchemaPageRef,
  SchemaStorage,
  WorkingSchemaFile,
  RevisionSnapshot,
  RevisionMetadata,
  CommitJournal,
  AgentWorkingCommitReceipt,
} from './schema-storage';

type RecordKind = typeof webSchemaRecords.$inferSelect.kind;

/** A schema store bound to one locked project's database transaction. */
export class WebSchemaStore implements SchemaStorage {
  private readonly db;
  constructor(
    connection: PoolConnection,
    private readonly projectId: string,
  ) {
    this.db = webQueries(connection);
  }

  private pageScope(pageId: string) {
    return and(eq(webSchemaRecords.projectId, this.projectId), eq(webSchemaRecords.pageId, pageId));
  }

  private async read<T>(pageId: string, kind: RecordKind, id = ''): Promise<T | undefined> {
    const [row] = await this.db
      .select({ document: webSchemaRecords.document })
      .from(webSchemaRecords)
      .where(
        and(
          this.pageScope(pageId),
          eq(webSchemaRecords.kind, kind),
          eq(webSchemaRecords.recordId, id),
        ),
      );
    return row?.document as T | undefined;
  }

  private async write(pageId: string, kind: RecordKind, document: object, id = ''): Promise<void> {
    const insert = this.db.insert(webSchemaRecords).values({
      projectId: this.projectId,
      pageId,
      kind,
      recordId: id,
      document,
    });
    // Revisions are append-only. Other records can advance within the transaction.
    if (kind === 'revision') await insert;
    else await insert.onDuplicateKeyUpdate({ set: { document } });
  }

  async readWorking(page: WorkingSchemaPageRef) {
    const working = await this.readWorkingIfPresent(page);
    if (!working) throw notFound('页面工作副本不存在');
    return working;
  }

  readWorkingIfPresent = (page: WorkingSchemaPageRef) =>
    this.read<WorkingSchemaFile>(page.pageId, 'working');

  writeWorking = (page: WorkingSchemaPageRef, value: WorkingSchemaFile) =>
    this.write(page.pageId, 'working', value);

  async readRevision(page: WorkingSchemaPageRef, id: string) {
    const revision = await this.readRevisionIfPresent(page, id);
    if (!revision) throw notFound('页面版本不存在');
    return revision;
  }

  readRevisionIfPresent = (page: WorkingSchemaPageRef, id: string) =>
    this.read<RevisionSnapshot>(page.pageId, 'revision', id);

  async listRevisions(
    page: WorkingSchemaPageRef,
    limit: number,
    offset: number,
  ): Promise<RevisionMetadata[]> {
    const rows = await this.db
      .select({ metadata: sql<unknown>`JSON_REMOVE(${webSchemaRecords.document}, '$.schema')` })
      .from(webSchemaRecords)
      .where(and(this.pageScope(page.pageId), eq(webSchemaRecords.kind, 'revision')))
      .orderBy(
        desc(sql`JSON_UNQUOTE(JSON_EXTRACT(${webSchemaRecords.document}, '$.createdAt'))`),
        desc(webSchemaRecords.recordId),
      )
      .limit(limit)
      .offset(offset);
    return rows.map(
      ({ metadata }) =>
        (typeof metadata === 'string' ? JSON.parse(metadata) : metadata) as RevisionMetadata,
    );
  }

  async hasRevision(
    page: WorkingSchemaPageRef,
    schemaHash: string,
    since: string,
  ): Promise<boolean> {
    const [match] = await this.db
      .select({ id: webSchemaRecords.recordId })
      .from(webSchemaRecords)
      .where(
        and(
          this.pageScope(page.pageId),
          eq(webSchemaRecords.kind, 'revision'),
          eq(
            sql<string>`JSON_UNQUOTE(JSON_EXTRACT(${webSchemaRecords.document}, '$.schemaHash'))`,
            schemaHash,
          ),
          gte(
            sql<string>`JSON_UNQUOTE(JSON_EXTRACT(${webSchemaRecords.document}, '$.createdAt'))`,
            since,
          ),
        ),
      )
      .limit(1);
    return Boolean(match);
  }

  writeRevision = (page: WorkingSchemaPageRef, snapshot: RevisionSnapshot) =>
    this.write(page.pageId, 'revision', snapshot, snapshot.revisionId);

  readJournal = (page: WorkingSchemaPageRef) => this.read<CommitJournal>(page.pageId, 'journal');
  writeJournal = (page: WorkingSchemaPageRef, journal: CommitJournal) =>
    this.write(page.pageId, 'journal', journal);

  async removeJournal(page: WorkingSchemaPageRef): Promise<void> {
    await this.db
      .delete(webSchemaRecords)
      .where(and(this.pageScope(page.pageId), eq(webSchemaRecords.kind, 'journal')));
  }

  readAgentCommit = (page: WorkingSchemaPageRef, runId: string) =>
    this.read<AgentWorkingCommitReceipt>(page.pageId, 'agent_commit', runId);

  writeAgentCommit = (page: WorkingSchemaPageRef, receipt: AgentWorkingCommitReceipt) =>
    this.write(page.pageId, 'agent_commit', receipt, receipt.runId);

  async removePage(page: WorkingSchemaPageRef): Promise<void> {
    await this.db.delete(webSchemaRecords).where(this.pageScope(page.pageId));
  }
}
