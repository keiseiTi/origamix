import type { WorkingDraftWriteOptions, SchemaPageRef } from './schema-contracts';
import { hashSchema } from './schema-hash';
import { type OrigamixPageSchema } from '@origamix/shared';
import { type AgentWorkingCommitReceipt, type WorkingSchemaFile } from './schema-storage';

export const prepareWorkingDraft = (
  page: SchemaPageRef,
  current: WorkingSchemaFile,
  schema: OrigamixPageSchema,
  options: WorkingDraftWriteOptions = {},
) => {
  const durableSchema = structuredClone(schema);
  const workingHash = hashSchema(durableSchema);
  const updated: WorkingSchemaFile =
    workingHash === current.workingHash
      ? current
      : {
          ...current,
          workingVersion: current.workingVersion + 1,
          workingHash,
          updatedAt: new Date().toISOString(),
          schema: durableSchema,
        };
  let receipt: AgentWorkingCommitReceipt | undefined;
  if (options.agentCommit) {
    receipt = {
      version: 1,
      state: 'prepared',
      runId: options.agentCommit.runId,
      projectId: options.agentCommit.projectId,
      pageId: page.pageId,
      baseWorkingVersion: current.workingVersion,
      resultWorkingVersion: updated.workingVersion,
      resultWorkingHash: updated.workingHash,
      operationDigest: options.agentCommit.operationDigest,
      ...(updated !== current
        ? {
            snapshots: {
              before: current.schema,
              beforeHash: current.workingHash,
              after: updated.schema,
            },
          }
        : {}),
      preparedAt: new Date().toISOString(),
    };
  }
  return { updated, receipt };
};
