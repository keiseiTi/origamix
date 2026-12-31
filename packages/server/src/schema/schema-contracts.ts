import type { DiagnosticLogger } from '../logging/logger';
import type {
  OrigamixPageSchema,
  ProjectManifest,
  ApiSnapshot,
  ProjectApiDocument,
} from '@origamix/shared';
import type { RevisionCommitOptions } from './revision-commit';
import type { WorkingSchemaPageRef, SchemaStorage } from './schema-storage';

export interface SchemaWriteOptions extends RevisionCommitOptions {
  /** Re-check cancellation or authority after queueing, before the first durable write. */
  beforeWrite?: () => void | Promise<void>;
}
export type WorkingDraftWriteStage = 'receipt_prepared' | 'working' | 'receipt_committed';
export interface AgentWorkingCommitInput {
  runId: string;
  projectId: string;
  operationDigest: string;
}
export interface WorkingDraftWriteOptions extends Pick<SchemaWriteOptions, 'beforeWrite'> {
  validateCandidate?: (schema: OrigamixPageSchema) => void | Promise<void>;
  apiBaseline?: ProjectApiDocument;
  agentCommit?: AgentWorkingCommitInput;
  diagnostics?: { logger?: DiagnosticLogger; requestId?: string };
  /** Test hook for deterministic interruption at a durable Agent write boundary. */
  afterWorkingStage?: (stage: WorkingDraftWriteStage) => void | Promise<void>;
}
export interface SchemaPersistence {
  apiSnapshot?: () => Promise<ApiSnapshot | undefined>;
  apiDocument?: () => Promise<ProjectApiDocument>;
  store: SchemaStorage;
  manifest: ProjectManifest;
}

export type FileSchemaPageRef = WorkingSchemaPageRef & {
  projectPath: string;
  slug: string;
  relativePath?: string;
  persistence?: never;
  withPersistence?: never;
};

export type DatabaseSchemaPageRef = WorkingSchemaPageRef & {
  projectPath?: never;
  projectId: string;
} & (
    | { persistence: SchemaPersistence; withPersistence?: never }
    | {
        persistence?: never;
        withPersistence<T>(action: (persistence: SchemaPersistence) => Promise<T>): Promise<T>;
      }
  );

export type SchemaPageRef = FileSchemaPageRef | DatabaseSchemaPageRef;
export const isFileSchemaPage = (page: SchemaPageRef): page is FileSchemaPageRef =>
  page.projectPath !== undefined;

export interface SchemaReadResult {
  schema: OrigamixPageSchema;
  revisionId: string;
}
export interface WorkingSchemaReadResult extends SchemaReadResult {
  workingVersion: number;
  workingHash: string;
  savedSchemaHash: string;
  baselineHash: string;
}
