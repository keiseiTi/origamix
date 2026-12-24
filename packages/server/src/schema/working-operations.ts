import type { SchemaPageRef } from './schema-contracts';
import { SchemaValidationError, validateWritableSchema } from './validation/schema-validation';
import { type OrigamixPageSchema, type WorkingSchemaOperation } from '@origamix/shared';
import { type WorkingSchemaFile } from './schema-storage';
import { applySchemaOperationBatch, SchemaOperationError } from './schema-operation-engine';

export interface WorkingOperationInput {
  baseWorkingVersion: number;
  operations: readonly WorkingSchemaOperation[];
}

export const prepareWorkingOperations = async (
  page: SchemaPageRef,
  current: Pick<WorkingSchemaFile, 'schema'>,
  input: WorkingOperationInput,
  requireExecutableFlows: boolean,
): Promise<OrigamixPageSchema> => {
  let candidate: OrigamixPageSchema;
  try {
    candidate = applySchemaOperationBatch(current.schema, input.operations).schema;
  } catch (error) {
    if (error instanceof SchemaOperationError)
      throw new SchemaValidationError({
        code: error.code,
        path: error.path ?? `/operations/${error.operationIndex}`,
        message: error.message,
        ...(error.path ? {} : { operationIndex: error.operationIndex }),
      });
    throw error;
  }
  const executableFlowIds = requireExecutableFlows
    ? changedFlowIds(current.schema, candidate, input)
    : undefined;
  await validateWritableSchema(page, candidate, executableFlowIds);
  return candidate;
};

// Validate only the changed flows so unrelated visual editor drafts survive.
export const changedFlowIds = (
  previous: OrigamixPageSchema,
  candidate: OrigamixPageSchema,
  input: WorkingOperationInput,
) => {
  const ids = new Set(
    input.operations.flatMap((operation) =>
      operation.operation === 'addFlow' ||
      operation.operation === 'updateFlow' ||
      operation.operation === 'setElementEventBinding'
        ? [operation.flowId]
        : [],
    ),
  );
  const key = (b: OrigamixPageSchema['bindElements'][number]) =>
    JSON.stringify([b.id, b.event, b.flowId]);
  const bindings = new Set(previous.bindElements.map(key));
  for (const b of candidate.bindElements) if (!bindings.has(key(b))) ids.add(b.flowId);
  return ids;
};
