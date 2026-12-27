import Ajv from 'ajv';
import type { ErrorObject, ValidateFunction } from 'ajv';
import { validateFlowSemantics, flowPointer } from '../flow/flow-validation.ts';
import type { FlowSemanticError } from '../flow/flow-validation.ts';
import addFormats from 'ajv-formats';
import { PageSchema, materialImports } from './page-schema.ts';
import type { OrigamixPageSchema } from './page-schema.ts';
import { SchemaOperationSchema, SchemaOperationBatchSchema } from './schema-operation.ts';
import type { SchemaOperation, SchemaOperationBatch } from './schema-operation.ts';
import { Check } from '@sinclair/typebox/value';

export interface ValidationResult {
  valid: boolean;
  errors: ErrorObject[];
}

export interface LayoutSemanticError {
  code: 'ROOT_NOT_FOUND' | 'LAYOUT_ELEMENT_NOT_FOUND' | 'LAYOUT_CYCLE' | 'INVALID_LAYOUT_PARENT';
  path: string;
  message: string;
}

export type SemanticError =
  | LayoutSemanticError
  | FlowSemanticError
  | {
      code: 'INVALID_BINDING' | 'INVALID_IMPORT';
      path: string;
      message: string;
    };

export interface PageValidationResult extends ValidationResult {
  semanticErrors: SemanticError[];
}

let ajv: Ajv | undefined;

const getAjv = (): Ajv => {
  if (!ajv) {
    ajv = new Ajv({ allErrors: true, strict: true });
    addFormats(ajv);
  }
  return ajv;
};

let pageValidator: ValidateFunction<OrigamixPageSchema> | undefined;

let operationValidator: ValidateFunction<SchemaOperation> | undefined;

let batchValidator: ValidateFunction<SchemaOperationBatch> | undefined;

const result = (errors: ErrorObject[] | null | undefined): ValidationResult => {
  return { valid: !errors, errors: errors ? [...errors] : [] };
};

const validateLayout = (
  page: OrigamixPageSchema,
  elementIds: Set<string>,
  errors: SemanticError[],
) => {
  if (!elementIds.has(page.layout.root)) {
    errors.push({
      code: 'ROOT_NOT_FOUND',
      path: '/layout/root',
      message: 'Root element does not exist',
    });
  }

  const visited = new Set<string>();
  const active = new Set<string>();
  const parents = new Set<string>();
  for (const [parentId, children] of Object.entries(page.layout.structure))
    for (const [index, childId] of children.entries()) {
      if (childId === page.layout.root || parents.has(childId))
        errors.push({
          code: 'INVALID_LAYOUT_PARENT',
          path: `/layout/structure/${parentId}/${index}`,
          message: 'The root cannot have a parent and each child must have exactly one parent',
        });
      parents.add(childId);
    }

  for (const elementId of elementIds) {
    if (elementId !== page.layout.root && !parents.has(elementId))
      errors.push({
        code: 'INVALID_LAYOUT_PARENT',
        path: `/elements/${flowPointer(elementId)}`,
        message: 'Each non-root element must belong to the page layout',
      });
  }

  const visit = (elementId: string): void => {
    if (active.has(elementId)) {
      errors.push({
        code: 'LAYOUT_CYCLE',
        path: `/layout/structure/${elementId}`,
        message: `Layout contains a cycle at ${elementId}`,
      });
      return;
    }
    if (visited.has(elementId)) return;

    visited.add(elementId);
    active.add(elementId);
    for (const childId of page.layout.structure[elementId] ?? []) {
      if (!elementIds.has(childId)) {
        errors.push({
          code: 'LAYOUT_ELEMENT_NOT_FOUND',
          path: `/layout/structure/${elementId}`,
          message: `Layout references missing element ${childId}`,
        });
        continue;
      }
      visit(childId);
    }
    active.delete(elementId);
  };

  for (const elementId of Object.keys(page.layout.structure)) {
    if (!elementIds.has(elementId)) {
      errors.push({
        code: 'LAYOUT_ELEMENT_NOT_FOUND',
        path: `/layout/structure/${elementId}`,
        message: `Layout key references missing element ${elementId}`,
      });
      continue;
    }
    visit(elementId);
  }
};
const validateBindings = (
  page: OrigamixPageSchema,
  elementIds: Set<string>,
  errors: SemanticError[],
) => {
  const bindings = new Set<string>();
  for (const [index, binding] of page.bindElements.entries()) {
    const key = JSON.stringify([binding.id, binding.event]);
    if (
      !elementIds.has(binding.id) ||
      !Object.hasOwn(page.flows, binding.flowId) ||
      bindings.has(key)
    )
      errors.push({
        code: 'INVALID_BINDING',
        path: `/bindElements/${index}`,
        message: 'Event binding must be unique and reference an existing element and flow',
      });
    bindings.add(key);
  }
};
const validatePageSemantics = (page: OrigamixPageSchema): SemanticError[] => {
  const errors: SemanticError[] = [];
  const elementIds = new Set(Object.keys(page.elements));

  try {
    const expected = materialImports(page);
    if (
      expected.length !== (page.imports?.length ?? 0) ||
      expected.some(
        (m, i) => m.name !== page.imports?.[i]?.name || m.version !== page.imports[i]?.version,
      )
    )
      throw new Error('物料依赖与页面不一致');
  } catch (e) {
    errors.push({
      code: 'INVALID_IMPORT',
      path: '/imports',
      message: e instanceof Error ? e.message : '物料依赖无效',
    });
  }
  validateLayout(page, elementIds, errors);
  for (const [flowId, flow] of Object.entries(page.flows))
    errors.push(...validateFlowSemantics(flow, `/flows/${flowPointer(flowId)}`));
  validateBindings(page, elementIds, errors);
  return errors;
};

export const validatePage = (value: unknown): PageValidationResult => {
  const validatePageSchema = (pageValidator ??= getAjv().compile<OrigamixPageSchema>(PageSchema));
  const structurallyValid = validatePageSchema(value);
  const structuralResult = result(validatePageSchema.errors);
  const semanticErrors = structurallyValid ? validatePageSemantics(value) : [];
  return {
    ...structuralResult,
    valid: structuralResult.valid && semanticErrors.length === 0,
    semanticErrors,
  };
};

export const validateSchemaOperation = (value: unknown): ValidationResult => {
  const validateSchemaOperationSchema = (operationValidator ??=
    getAjv().compile<SchemaOperation>(SchemaOperationSchema));
  validateSchemaOperationSchema(value);
  return result(validateSchemaOperationSchema.errors);
};

export const validateSchemaOperationBatch = (value: unknown): ValidationResult => {
  const validateSchemaOperationBatchSchema = (batchValidator ??=
    getAjv().compile<SchemaOperationBatch>(SchemaOperationBatchSchema));
  validateSchemaOperationBatchSchema(value);
  return result(validateSchemaOperationBatchSchema.errors);
};

/** Interpreted validation for CSP-restricted design surfaces; no generated JavaScript. */
export const isPageSchema = (value: unknown): value is OrigamixPageSchema =>
  Check(PageSchema, value) && validatePageSemantics(value).length === 0;
