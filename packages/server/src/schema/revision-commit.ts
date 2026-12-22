import { nanoid } from 'nanoid';
import { type ChangeSource, type OrigamixPageSchema, validatePage } from '@origamix/shared';

import { invalid } from '../errors';
import { hashSchema } from './schema-hash';
import {
  WORKING_SCHEMA_FILE_VERSION,
  type WorkingSchemaPageRef,
  type SchemaStorage,
  type RevisionSnapshot,
  type CommitJournal,
  type WorkingSchemaFile,
} from './schema-storage';

export type SchemaWriteStage = 'prepared' | 'revision' | 'schema';
export interface RevisionCommitOptions {
  /** Test/host hook used to simulate interruption after a durable write stage. */
  afterStage?: (stage: SchemaWriteStage) => void | Promise<void>;
}

export const validateSnapshot = (snapshot: RevisionSnapshot, expectedId: string): void => {
  if (snapshot.revisionId !== expectedId) throw invalid('页面 Revision 快照不匹配');
  if (
    !snapshot.revisionId ||
    Number.isNaN(Date.parse(snapshot.createdAt)) ||
    hashSchema(snapshot.schema) !== snapshot.schemaHash
  )
    throw invalid('Revision 内容校验失败');
  if (!validatePage(snapshot.schema).valid) throw invalid('Revision Schema 校验失败');
};
export const createRevisionSnapshot = (
  schema: OrigamixPageSchema,
  source: ChangeSource,
  parentRevisionId: string | null,
): RevisionSnapshot => {
  return {
    revisionId: `revision_${nanoid()}`,
    parentRevisionId,
    source,
    createdAt: new Date().toISOString(),
    schemaHash: hashSchema(schema),
    schema,
  };
};

const requireCurrentWorking = (
  page: WorkingSchemaPageRef,
  working: WorkingSchemaFile,
): WorkingSchemaFile => {
  if (working.version !== WORKING_SCHEMA_FILE_VERSION) throw invalid('页面工作副本版本无效');
  if (working.pageId !== page.pageId) throw invalid('页面工作副本归属无效');
  return working;
};

const workingAtSnapshot = (
  page: WorkingSchemaPageRef,
  previous: WorkingSchemaFile | undefined,
  snapshot: RevisionSnapshot,
): WorkingSchemaFile => {
  if (
    previous?.lastSavedRevisionId === snapshot.revisionId &&
    previous.workingHash === snapshot.schemaHash &&
    previous.savedSchemaHash === snapshot.schemaHash
  )
    return previous;
  return {
    version: WORKING_SCHEMA_FILE_VERSION,
    pageId: page.pageId,
    workingVersion: (previous?.workingVersion ?? 0) + 1,
    workingHash: snapshot.schemaHash,
    lastSavedRevisionId: snapshot.revisionId,
    savedSchemaHash: snapshot.schemaHash,
    baselineHash: previous?.baselineHash ?? snapshot.schemaHash,
    updatedAt: new Date().toISOString(),
    schema: snapshot.schema,
  };
};

/** Internal commit/recovery protocol; callers must hold the page queue. */
export class RevisionCommit {
  constructor(private readonly store: SchemaStorage) {}

  async commit(
    page: WorkingSchemaPageRef,
    snapshot: RevisionSnapshot,
    options: RevisionCommitOptions,
  ): Promise<{ schema: OrigamixPageSchema; revisionId: string }> {
    await this.store.writeJournal(page, {
      version: 1,
      pageId: page.pageId,
      previousRevisionId: snapshot.parentRevisionId,
      targetRevisionId: snapshot.revisionId,
      createdAt: snapshot.createdAt,
    } satisfies CommitJournal);
    await options.afterStage?.('prepared');
    await this.store.writeRevision(page, snapshot);
    await options.afterStage?.('revision');
    const storedPrevious = await this.store.readWorkingIfPresent(page);
    const previous = storedPrevious ? requireCurrentWorking(page, storedPrevious) : undefined;
    await this.store.writeWorking(page, workingAtSnapshot(page, previous, snapshot));
    await options.afterStage?.('schema');
    await this.store.removeJournal(page);
    return { schema: snapshot.schema, revisionId: snapshot.revisionId };
  }

  async recover(page: WorkingSchemaPageRef): Promise<WorkingSchemaFile | undefined> {
    return (await this.recoverWithSnapshot(page))?.working;
  }

  async recoverWithSnapshot(page: WorkingSchemaPageRef) {
    let snapshot: RevisionSnapshot | undefined;
    let storedWorking = await this.store.readWorkingIfPresent(page);
    const journal = await this.store.readJournal(page);
    if (journal) {
      if (journal.version !== 1 || journal.pageId !== page.pageId)
        throw invalid('页面恢复记录无效');
      const target = await this.store.readRevisionIfPresent(page, journal.targetRevisionId);
      if (target) {
        validateSnapshot(target, journal.targetRevisionId);
        if (target.parentRevisionId !== journal.previousRevisionId)
          throw invalid('页面恢复记录与 Revision 不匹配');
        const previous = storedWorking ? requireCurrentWorking(page, storedWorking) : undefined;
        snapshot = target;
        storedWorking = workingAtSnapshot(page, previous, target);
        await this.store.writeWorking(page, storedWorking);
      }
      await this.store.removeJournal(page);
    }

    if (!storedWorking) return undefined;
    const working = requireCurrentWorking(page, storedWorking);
    if (!snapshot) {
      snapshot = await this.store.readRevision(page, working.lastSavedRevisionId);
      validateSnapshot(snapshot, working.lastSavedRevisionId);
    }
    if (
      working.pageId !== page.pageId ||
      !Number.isSafeInteger(working.workingVersion) ||
      working.workingVersion < 1 ||
      !working.lastSavedRevisionId ||
      !working.baselineHash ||
      Number.isNaN(Date.parse(working.updatedAt)) ||
      hashSchema(working.schema) !== working.workingHash ||
      working.savedSchemaHash !== snapshot.schemaHash
    )
      throw invalid('页面工作副本无效');
    return { working, snapshot };
  }
}
