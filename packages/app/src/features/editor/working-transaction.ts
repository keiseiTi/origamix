import type { OrigamixPageSchema, WorkingSchemaOperation } from '@origamix/shared';

export type WorkingPageScope = Readonly<{ projectId: string; pageId: string }>;
export type WorkingSnapshot = Readonly<{
  scope: WorkingPageScope;
  workingVersion: number;
  schema: OrigamixPageSchema;
}>;

/** One transaction becomes one atomic Working update, never a Revision or Apply. */
export type WorkingTransaction = Readonly<{
  scope: WorkingPageScope;
  baseWorkingVersion: number;
  operations: readonly [WorkingSchemaOperation, ...WorkingSchemaOperation[]];
}>;
