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
      css: Type.Optional(Type.String({ maxLength: 65536 })),
      source: Type.String({ minLength: 1, maxLength: 262144 }),
      settings: Type.String({ maxLength: 16384 }),
    },
    { additionalProperties: false },
  ),
]);
export type MaterialPackage = Static<typeof MaterialPackageSchema>;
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
  try {
    const config = JSON.parse(input.settings);
    return (
      !!input.source.trim() &&
      config !== null &&
      typeof config === 'object' &&
      !Array.isArray(config)
    );
  } catch {
    return false;
  }
};
export const schemaMaterial = (block: BlockDefinition, version: string): MaterialPackage => ({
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
          type: item.kind === 'umd' ? 'umd' : 'schemaReference',
          props: {
            alias: title,
            materialName: name,
            materialVersion: version,
            ...(item.kind === 'umd'
              ? { bundle: item.source, css: item.css ?? '', settings: item.settings, height: 180 }
              : {
                  bundle: JSON.stringify(item.block),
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
// References are immutable instances. Expand a copy once per runtime session, never the editor document.
export const expandMaterialReferences = (page: OrigamixPageSchema): OrigamixPageSchema => {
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
    const block: unknown = JSON.parse(String(props.bundle));
    if (
      !Check(BlockDefinitionSchema, block) ||
      !isPageSchema(block.schema) ||
      block.schema.imports?.length
    )
      throw Error('Schema 引用无效');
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
