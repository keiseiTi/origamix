import { currentActor } from '../actor';
import { jsonText } from '../database/mysql-json';
import { and, or, max, desc, eq, inArray, sql } from 'drizzle-orm';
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
    private readonly checkWrite?: () => Promise<void>,
  ) {
    this.db = webQueries(connection);
  }

  // Scoped to one export batch on this locked connection. Journal recovery always reads live records.
  private readonly exportReads = new Map<string, Map<string, unknown>>();

  async preloadExportPages(pageIds: string[]) {
    this.exportReads.clear();
    const records = webSchemaRecords;
    const rows = await this.db
      .select()
      .from(records)
      .where(
        and(
          eq(records.projectId, this.projectId),
          inArray(records.pageId, pageIds),
          inArray(records.kind, ['working', 'journal']),
          eq(records.recordId, ''),
        ),
      );
    const recovering = new Set(
      rows.filter((row) => row.kind === 'journal').map((row) => row.pageId),
    );
    const revisions = [];
    for (const { pageId, kind, document } of rows) {
      if (kind !== 'working' || recovering.has(pageId)) continue;
      const id = (document as WorkingSchemaFile)?.lastSavedRevisionId;
      if (typeof id !== 'string' || !id) continue;
      this.exportReads.set(
        pageId,
        new Map<string, unknown>([
          ['working', document],
          ['journal', undefined],
        ]),
      );
      revisions.push(and(eq(records.pageId, pageId), eq(records.recordId, id)));
    }
    if (!revisions.length) return;
    const saved = await this.db
      .select()
      .from(records)
      .where(
        and(eq(records.projectId, this.projectId), eq(records.kind, 'revision'), or(...revisions)),
      );
    for (const row of saved)
      this.exportReads.get(row.pageId)?.set('revision:' + row.recordId, row.document);
  }

  private pageScope(pageId: string) {
    return and(eq(webSchemaRecords.projectId, this.projectId), eq(webSchemaRecords.pageId, pageId));
  }

  private async read<T>(pageId: string, kind: RecordKind, id = ''): Promise<T | undefined> {
    const batch = this.exportReads.get(pageId);
    const key = id ? kind + ':' + id : kind;
    if (batch?.has(key)) {
      const document = batch.get(key);
      batch.delete(key);
      return document as T | undefined;
    }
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
    await this.checkWrite?.();
    const updatedBy = currentActor().subject;
    this.exportReads.delete(pageId);
    const insert = this.db.insert(webSchemaRecords).values({
      projectId: this.projectId,
      pageId,
      kind,
      recordId: id,
      updatedBy,
      document,
    });
    // Revisions are append-only. Other records can advance within the transaction.
    if (kind === 'revision') await insert;
    else await insert.onDuplicateKeyUpdate({ set: { document, updatedBy } });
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
        desc(jsonText(webSchemaRecords.document, 'createdAt')),
        desc(webSchemaRecords.recordId),
      )
      .limit(limit)
      .offset(offset);
    return rows.map(
      ({ metadata }) =>
        (typeof metadata === 'string' ? JSON.parse(metadata) : metadata) as RevisionMetadata,
    );
  }

  async latestRevisionTimes(page: WorkingSchemaPageRef, hashes: string[]) {
    const hash = jsonText(webSchemaRecords.document, 'schemaHash');
    const rows = await this.db
      .select({
        hash,
        latest: max(jsonText(webSchemaRecords.document, 'createdAt')),
      })
      .from(webSchemaRecords)
      .where(
        and(
          this.pageScope(page.pageId),
          eq(webSchemaRecords.kind, 'revision'),
          inArray(hash, hashes),
        ),
      )
      .groupBy(hash);
    return new Map(rows.map((row) => [row.hash, row.latest!]));
  }
  writeRevision = (page: WorkingSchemaPageRef, snapshot: RevisionSnapshot) =>
    this.write(page.pageId, 'revision', snapshot, snapshot.revisionId);

  readJournal = (page: WorkingSchemaPageRef) => this.read<CommitJournal>(page.pageId, 'journal');
  writeJournal = (page: WorkingSchemaPageRef, journal: CommitJournal) =>
    this.write(page.pageId, 'journal', journal);

  async removeJournal(page: WorkingSchemaPageRef): Promise<void> {
    await this.checkWrite?.();
    await this.db
      .delete(webSchemaRecords)
      .where(and(this.pageScope(page.pageId), eq(webSchemaRecords.kind, 'journal')));
  }

  readAgentCommit = (page: WorkingSchemaPageRef, runId: string) =>
    this.read<AgentWorkingCommitReceipt>(page.pageId, 'agent_commit', runId);

  writeAgentCommit = (page: WorkingSchemaPageRef, receipt: AgentWorkingCommitReceipt) =>
    this.write(page.pageId, 'agent_commit', receipt, receipt.runId);

  async removePage(page: WorkingSchemaPageRef): Promise<void> {
    await this.checkWrite?.();
    await this.db.delete(webSchemaRecords).where(this.pageScope(page.pageId));
  }
}
