import type { RevisionHistory } from '@origamix/shared';
import type { SchemaPageRef } from './schema-contracts';
import type { WorkingSchemaFile, SchemaStorage } from './schema-storage';

export const readRevisionHistory = async (
  store: SchemaStorage,
  page: SchemaPageRef,
  working: WorkingSchemaFile,
  offset: number,
): Promise<RevisionHistory> => {
  const limit = 50;
  const snapshots = await store.listRevisions(page, limit + 1, offset);
  return {
    ...(snapshots.length > limit ? { nextOffset: offset + limit } : {}),
    revisions: snapshots.slice(0, limit).map((snapshot) => ({
      revisionId: snapshot.revisionId,
      parentRevisionId: snapshot.parentRevisionId,
      source: snapshot.source,
      createdAt: snapshot.createdAt,
      schemaHash: snapshot.schemaHash,
      isCurrent: snapshot.revisionId === working.lastSavedRevisionId,
      isApplied: !page.persistence && snapshot.schemaHash === working.baselineHash,
    })),
  };
};
