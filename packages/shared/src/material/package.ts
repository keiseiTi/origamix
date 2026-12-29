import { codeType, CodeContractSchema, validContract } from './code-contract.ts';
import { Type, type Static } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
import {
  validBlockParameters,
  instantiateBlock,
  BlockDefinitionSchema,
  type BlockDefinition,
} from '../block/block.ts';
import {
  type OrigamixPageSchema,
  MaterialImportSchema,
  syncMaterialImports,
} from '../page/page-schema.ts';
import { isPageSchema } from '../page/page-validation.ts';
import { SCHEMA_VERSION } from '../version.ts';

const fields = {
  ...MaterialImportSchema.properties,
  origin: Type.Optional(
    Type.Union(['builtin', 'upload', 'agent', 'project'].map((v) => Type.Literal(v))),
  ),
  title: Type.String({ minLength: 1, maxLength: 80 }),
  description: Type.String({ maxLength: 500 }),
};
export const MaterialPackageSchema = Type.Union([
  Type.Object(
    { ...fields, kind: Type.Literal('schema'), block: BlockDefinitionSchema },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      ...fields,
      kind: Type.Literal('umd'),
      contract: Type.Optional(CodeContractSchema),
      tsx: Type.Optional(Type.String({ minLength: 1, maxLength: 32000 })),
      adapter: Type.Optional(Type.Literal('react')),
      css: Type.Optional(Type.String({ maxLength: 65536 })),
      source: Type.String({ minLength: 1, maxLength: 262144 }),
      settings: Type.String({ maxLength: 16384 }),
    },
    { additionalProperties: false },
  ),
]);
export type MaterialPackage = Static<typeof MaterialPackageSchema>;
export type MaterialSummary = Pick<
  MaterialPackage,
  'name' | 'version' | 'kind' | 'title' | 'description' | 'origin'
>;
export const MaterialQuerySchema = Type.Object(
  {
    query: Type.Optional(Type.String({ maxLength: 165 })),
    after: Type.Optional(Type.String({ minLength: 1, maxLength: 165 })),
    kind: Type.Optional(Type.Union([Type.Literal('umd'), Type.Literal('schema')])),
    includeBuiltin: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type MaterialQuery = Static<typeof MaterialQuerySchema>;
export interface MaterialList {
  builtin: MaterialPackage[];
  items: MaterialSummary[];
  next: string | null;
}

export const materialKey = (m: Pick<MaterialPackage, 'name' | 'version'>) =>
  m.name + '@' + m.version;
export const isMaterialPackage = (input: unknown): input is MaterialPackage => {
  if (!Check(MaterialPackageSchema, input) || !input.title.trim()) return false;
  if (input.kind === 'schema')
    return (
      isPageSchema(input.block.schema) &&
      validBlockParameters(input.block) &&
      !input.block.schema.imports?.length &&
      JSON.stringify(input.block).length <= 262144
    );
  return (
    !!input.source.trim() &&
    validCodeSettings(input, input.settings) &&
    (!input.tsx || input.adapter === 'react')
  );
};
export const schemaMaterial = (block: BlockDefinition, version: string): MaterialPackage => ({
  origin: 'builtin',
  name: block.id,
  title: block.title,
  description: block.description,
  kind: 'schema',
  version,
  block,
});
export const resolveMaterial = (
  item: MaterialPackage,
  mode: 'expand' | 'reference' = 'expand',
): BlockDefinition => {
  if (!isMaterialPackage(item)) throw new Error('物料包格式无效');
  const { name, version, title, description } = item;
  const id =
    'installed-' + name + '-' + Array.from(version, (c) => c.charCodeAt(0).toString(16)).join('');
  if (item.kind === 'schema' && mode === 'expand')
    return {
      ...structuredClone(item.block),
      id,
      title: title + ' · ' + version + ' · 展开',
      description,
    };
  const params = item.kind === 'schema' ? item.block.parameters : [];
  const block: BlockDefinition = {
    id: item.kind === 'schema' ? id + '-ref' : id,
    title: title + ' · ' + version + (item.kind === 'schema' ? ' · 引用' : ''),
    description,
    parameters: params.map((p, i) => ({
      ...p,
      paths: [['elements', 'root', 'props', 'parameters', 'p' + i]],
    })),
    schema: {
      elements: {
        root: {
          type: item.kind === 'umd' ? codeType(item) : 'schemaReference',
          props: {
            alias: title,
            materialName: name,
            materialVersion: version,
            ...(item.kind === 'umd'
              ? { settings: item.settings, height: 180 }
              : {
                  parameters: Object.fromEntries(params.map((_, i) => ['p' + i, ''])),
                }),
          },
        },
      },
      layout: { root: 'root', structure: { root: [] } },
      flows: {},
      bindElements: [],
      context: { globalVariables: [] },
      extensions: { origamix: { schemaVersion: SCHEMA_VERSION } },
    },
  };
  syncMaterialImports(block.schema);
  return block;
};

export const resolveInstalledMaterials = (items: readonly MaterialPackage[]) =>
  items.flatMap((item) =>
    item.kind === 'schema'
      ? [resolveMaterial(item), resolveMaterial(item, 'reference')]
      : [resolveMaterial(item)],
  );
export const validCodeSettings = (
  item: Extract<MaterialPackage, { kind: 'umd' }>,
  value: unknown,
) => {
  if (typeof value !== 'string' || value.length > 16384) return false;
  try {
    const settings = JSON.parse(value);
    return (
      settings !== null &&
      typeof settings === 'object' &&
      !Array.isArray(settings) &&
      (!item.contract || validContract(item.contract, settings))
    );
  } catch {
    return false;
  }
};
export const resolvePageMaterials = (
  page: OrigamixPageSchema,
  installed: readonly MaterialPackage[],
) => {
  const index = new Map(installed.map((item) => [materialKey(item), item]));
  if (index.size !== installed.length) throw Error('项目物料版本重复');
  const items = (page.imports ?? []).map((ref) => {
    const item = index.get(materialKey(ref));
    if (!item || !isMaterialPackage(item)) throw Error('物料未安装或无效：' + materialKey(ref));
    return item;
  });
  for (const { type, props } of Object.values(page.elements)) {
    if (type !== 'schemaReference' && !type.startsWith('code_')) continue;
    const item = index.get(String(props.materialName) + '@' + String(props.materialVersion));
    if (
      !item ||
      !items.includes(item) ||
      ['bundle', 'source', 'tsx', 'css'].some((key) => Object.hasOwn(props, key)) ||
      (item.kind === 'umd' && !validCodeSettings(item, props.settings)) ||
      type !== (item.kind === 'umd' ? codeType(item) : 'schemaReference')
    )
      throw Error('物料引用类型或版本无效：' + String(props.materialName));
  }
  return items;
};

// References are immutable instances. Expand a copy once per runtime session, never the editor document.
export const expandMaterialReferences = (
  page: OrigamixPageSchema,
  installed: readonly MaterialPackage[],
): OrigamixPageSchema => {
  return expandSchemaBlocks(page, resolvePageMaterials(page, installed));
};

const expandSchemaBlocks = (page: OrigamixPageSchema, items: readonly MaterialPackage[]) => {
  const refs = Object.entries(page.elements).filter(([, e]) => e.type === 'schemaReference');
  if (!refs.length) return page;
  let result = structuredClone(page);
  let index = 0;
  const used = new Set([
    ...Object.keys(page.elements),
    ...Object.keys(page.flows),
    ...Object.values(page.flows).flatMap((flow) => Object.keys(flow.nodes)),
    ...page.context.globalVariables.map((v) => v.name),
  ]);
  const next = () => {
    let id: string;
    do {
      id = 'reference_' + ++index;
    } while (used.has(id));
    used.add(id);
    return id;
  };
  for (const [parentId, { props }] of refs) {
    const item = items.find(
      (m) => m.name === props.materialName && m.version === props.materialVersion,
    );
    if (item?.kind !== 'schema') throw Error('Schema 引用无效');
    const { block } = item;
    const values = props.parameters as Record<string, string>;
    if (
      !values ||
      typeof values !== 'object' ||
      Array.isArray(values) ||
      Object.keys(values).length !== block.parameters.length ||
      block.parameters.some(
        (_, i) => typeof values['p' + i] !== 'string' || !values['p' + i]?.trim(),
      )
    )
      throw Error('引用参数缺失或无效');
    const parameters = Object.fromEntries(
      block.parameters.map((p, i) => [p.name, values['p' + i]]),
    );
    result.elements[parentId] = { type: 'container', props: { padding: 0 } };
    syncMaterialImports(result);
    result = instantiateBlock({
      block,
      schema: result,
      parentId,
      parameters,
      createId: next,
      createElementId: next,
    }).schema;
  }
  return result;
};

// Execution is registered by the host, never copied into page props or operations.
export const resolveRuntimePage = (page: unknown, installed: readonly MaterialPackage[]) => {
  if (!isPageSchema(page)) throw Error('物料引用与页面声明不一致');
  return expandMaterialReferences(page, installed);
};
