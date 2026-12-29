import { isSafePropertyKey } from '../json.ts';
import { Type, type Static } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
import { PageSchema, syncMaterialImports, type OrigamixPageSchema } from '../page/page-schema.ts';
import { isPageSchema } from '../page/page-validation.ts';
import type { SchemaOperation } from '../page/schema-operation.ts';
import { createBlockReferences, expandBlockFlows } from './block-references.ts';

export const BlockDefinitionSchema = Type.Object(
  {
    id: Type.String({ pattern: '^[a-z][a-z0-9-]*$' }),
    title: Type.String({ minLength: 1 }),
    description: Type.String(),
    schema: PageSchema,
    parameters: Type.Array(
      Type.Object(
        {
          name: Type.String({ pattern: '^[A-Za-z][A-Za-z0-9_]*$' }),
          label: Type.String(),
          paths: Type.Array(Type.Array(Type.String(), { minItems: 1 }), { minItems: 1 }),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);
export type BlockDefinition = Static<typeof BlockDefinitionSchema>;

interface BlockInput {
  block: BlockDefinition;
  schema: OrigamixPageSchema;
  parentId: string;
  index?: number;
  parameters: Record<string, string>;
  createId: () => string;
  createElementId: (type: string, isTaken: (id: string) => boolean) => string;
}
const parameterTarget = (schema: OrigamixPageSchema, path: string[]) => {
  let target: unknown = schema;
  for (const [index, key] of path.entries()) {
    if (
      !isSafePropertyKey(key) ||
      !target ||
      typeof target !== 'object' ||
      !Object.hasOwn(target, key)
    )
      return;
    const record = target as Record<string, unknown>;
    if (index === path.length - 1) return record;
    target = record[key];
  }
};
export const validBlockParameters = (block: BlockDefinition) =>
  new Set(block.parameters.map((p) => p.name)).size === block.parameters.length &&
  block.parameters.every((p) => p.paths.every((path) => !!parameterTarget(block.schema, path)));

const prepareFragment = (input: BlockInput) => {
  const { block, schema, parentId } = input;
  if (!Check(BlockDefinitionSchema, block) || !isPageSchema(block.schema) || !isPageSchema(schema))
    throw new Error('组合模块结构无效');
  if (!Object.hasOwn(schema.elements, parentId)) throw new Error('目标容器不存在');
  const fragment = structuredClone(block.schema);
  const visited = new Set<string>();
  const visit = (id: string) => {
    if (visited.has(id)) return;
    visited.add(id);
    for (const child of fragment.layout.structure[id] ?? []) visit(child);
  };
  visit(fragment.layout.root);
  if (visited.size !== Object.keys(fragment.elements).length) throw new Error('模块含有不可达元素');
  for (const parameter of block.parameters) {
    const value = input.parameters[parameter.name]?.trim();
    if (!value) throw new Error(`请配置${parameter.label}`);
    for (const path of parameter.paths) {
      const target = parameterTarget(fragment, path);
      if (!target) throw new Error('模块参数路径无效');
      target[path.at(-1)!] = value;
    }
  }
  return fragment;
};
const allocateIds = (input: BlockInput, fragment: OrigamixPageSchema) => {
  const { schema } = input;
  const used = new Set([
    ...Object.keys(schema.elements),
    ...Object.keys(schema.flows),
    ...Object.values(schema.flows).flatMap((flow) => Object.keys(flow.nodes)),
    ...schema.context.globalVariables.map((variable) => variable.name),
  ]);
  const reserve = (id: string) => {
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(id) || used.has(id)) throw new Error('组合模块标识冲突');
    used.add(id);
    return id;
  };
  const fresh = () => reserve(input.createId());
  const elements = new Map(
    Object.entries(fragment.elements).map(([id, { type }]) => [
      id,
      reserve(input.createElementId(type, (candidate) => used.has(candidate))),
    ]),
  );
  const flows = new Map(Object.keys(fragment.flows).map((id) => [id, fresh()]));
  const variables = new Map(
    fragment.context.globalVariables.map((variable) => [variable.name, fresh()]),
  );
  return { elements, flows, variables, fresh };
};
const expandFragment = (
  schema: OrigamixPageSchema,
  fragment: OrigamixPageSchema,
  { elements, flows, variables, fresh }: ReturnType<typeof allocateIds>,
) => {
  const references = createBlockReferences(elements, variables);
  const { mapElement, rewrite } = references;
  const expanded = Object.fromEntries(
    Object.entries(fragment.elements).map(([id, element]) => [
      mapElement(id),
      { ...element, props: rewrite(element.props, new Map()) as Record<string, unknown> },
    ]),
  );
  const structure = Object.fromEntries(
    Object.entries(fragment.layout.structure)
      .filter(([, children]) => children.length > 0)
      .map(([id, children]) => [mapElement(id), children.map(mapElement)]),
  );
  const expandedFlows = expandBlockFlows(fragment, flows, variables, fresh, references);
  const bindings = fragment.bindElements.map((binding) => ({
    ...binding,
    id: mapElement(binding.id),
    flowId: flows.get(binding.flowId)!,
  }));
  const globalVariables = [
    ...schema.context.globalVariables,
    ...fragment.context.globalVariables.map((variable) => ({
      ...variable,
      name: variables.get(variable.name)!,
    })),
  ];
  const rootId = mapElement(fragment.layout.root);
  return { expanded, structure, expandedFlows, bindings, globalVariables, rootId };
};
/** One expansion produces ordinary nodes. Only protocol references are rewritten; code is never evaluated. */
export const instantiateBlock = (
  input: BlockInput,
): { schema: OrigamixPageSchema; operations: SchemaOperation[]; rootId: string } => {
  const { schema, parentId } = input;
  const fragment = prepareFragment(input);
  const ids = allocateIds(input, fragment);
  const { expanded, structure, expandedFlows, bindings, globalVariables, rootId } = expandFragment(
    schema,
    fragment,
    ids,
  );
  const children = [...(schema.layout.structure[parentId] ?? [])];
  const index = input.index ?? children.length;
  if (!Number.isInteger(index) || index < 0 || index > children.length)
    throw new Error('模块插入位置无效');
  children.splice(index, 0, rootId);
  const candidate: OrigamixPageSchema = {
    ...schema,
    elements: { ...schema.elements, ...expanded },
    layout: {
      ...schema.layout,
      structure: { ...schema.layout.structure, ...structure, [parentId]: children },
    },
    flows: { ...schema.flows, ...expandedFlows },
    bindElements: [...schema.bindElements, ...bindings],
    context: { globalVariables },
  };
  syncMaterialImports(candidate);
  if (!isPageSchema(candidate)) throw new Error('组合模块展开结果无效');
  const operations: SchemaOperation[] = [
    {
      operation: 'insertSubtree',
      rootElementId: rootId,
      elements: expanded,
      structure,
      parentId,
      index,
    },
    ...Object.entries(expandedFlows).map(([flowId, flow]): SchemaOperation => ({
      operation: 'addFlow',
      flowId,
      flow,
    })),
    ...bindings.map((binding) => ({
      operation: 'setElementEventBinding' as const,
      elementId: binding.id,
      event: binding.event,
      flowId: binding.flowId,
    })),
    ...(ids.variables.size ? [{ operation: 'updatePageContext' as const, globalVariables }] : []),
  ];
  return { schema: candidate, operations, rootId };
};
