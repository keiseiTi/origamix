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
  current: WorkingSchemaFile,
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
  // Agent completion must produce executable changes, while unrelated editor drafts survive.
  const executableFlowIds = requireExecutableFlows
    ? new Set(
        input.operations.flatMap((operation) =>
          operation.operation === 'addFlow' ||
          operation.operation === 'updateFlow' ||
          operation.operation === 'setElementEventBinding'
            ? [operation.flowId]
            : [],
        ),
      )
    : undefined;
  if (executableFlowIds) {
    const bindingKey = (binding: OrigamixPageSchema['bindElements'][number]): string =>
      JSON.stringify([binding.id, binding.event, binding.flowId]);
    const previousBindings = new Set(current.schema.bindElements.map(bindingKey));
    for (const binding of candidate.bindElements)
      if (!previousBindings.has(bindingKey(binding))) executableFlowIds.add(binding.flowId);
  }
  await validateWritableSchema(page, candidate, executableFlowIds);
  return candidate;
};
