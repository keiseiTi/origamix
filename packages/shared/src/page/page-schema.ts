import { Type } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
import type { Static } from '@sinclair/typebox';
import { PageFlowSchema, FlowIdSchema, ElementEventBindingSchema } from '../flow/flow-schema.ts';
import { SCHEMA_VERSION, SEMVER_PATTERN } from '../version.ts';

// Element identities remain stable across editor commands and persisted drafts.
export const ElementIdSchema = Type.String({ pattern: '^[A-Za-z][A-Za-z0-9_-]*$' });

export const RevisionIdSchema = Type.String({ pattern: '^revision_[A-Za-z0-9_-]+$' });

export const PageElementSchema = Type.Object(
  { type: Type.String({ minLength: 1 }), props: Type.Record(Type.String(), Type.Unknown()) },
  { additionalProperties: false },
);

export const GlobalVariableSchema = Type.Object({
  name: Type.String(),
  description: Type.Optional(Type.String()),
  type: Type.Optional(Type.String()),
  defaultValue: Type.Optional(Type.Unknown()),
});

export type GlobalVariable = Static<typeof GlobalVariableSchema>;

export const MaterialImportSchema = Type.Object(
  {
    name: Type.String({ pattern: '^[a-z][a-z0-9-]{0,63}$' }),
    version: Type.String({ pattern: SEMVER_PATTERN, maxLength: 100 }),
  },
  { additionalProperties: false },
);
export type MaterialImport = Static<typeof MaterialImportSchema>;
// Instance configuration is validated by the owning material manifest.
export const MaterialInstanceReferenceSchema = Type.Object({
  materialName: MaterialImportSchema.properties.name,
  materialVersion: MaterialImportSchema.properties.version,
  tsx: Type.Optional(Type.Never()),
  source: Type.Optional(Type.Never()),
  bundle: Type.Optional(Type.Never()),
  css: Type.Optional(Type.Never()),
});
export type MaterialInstanceReference = Static<typeof MaterialInstanceReferenceSchema>;
export const PageSchema = Type.Object(
  {
    imports: Type.Optional(Type.Array(MaterialImportSchema)),
    elements: Type.Record(ElementIdSchema, PageElementSchema),
    layout: Type.Object(
      {
        root: ElementIdSchema,
        structure: Type.Record(ElementIdSchema, Type.Array(ElementIdSchema)),
      },
      { additionalProperties: false },
    ),
    flows: Type.Record(Type.String(), PageFlowSchema, { propertyNames: FlowIdSchema }),
    bindElements: Type.Array(ElementEventBindingSchema),
    context: Type.Object(
      { globalVariables: Type.Array(GlobalVariableSchema) },
      { additionalProperties: false },
    ),
    extensions: Type.Object(
      {
        flowGraph: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
        origamix: Type.Object(
          { schemaVersion: Type.Literal(SCHEMA_VERSION) },
          { additionalProperties: false },
        ),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

export type OrigamixPageSchema = Static<typeof PageSchema>;

/** Editor labels use aliases first, then the localized material title. IDs remain the mutation identity. */
export const getElementLabel = (
  elementId: string,
  element?: { type?: string; props?: Record<string, unknown> },
  materialTitle?: string,
): string => {
  const alias = element?.props?.alias;
  return typeof alias === 'string' && alias.trim()
    ? alias
    : materialTitle || element?.type || elementId;
};

/** Agent references keep unaliased elements distinguishable by their stable ID. */
export const getAgentElementLabel = (
  elementId: string,
  element?: { type?: string; props?: Record<string, unknown> },
  materialTitle?: string,
): string => {
  const alias = element?.props?.alias;
  return typeof alias === 'string' && alias.trim()
    ? alias
    : element?.type
      ? `${elementId}（${materialTitle || element.type}）`
      : elementId;
};

export const materialImports = (page: OrigamixPageSchema) => {
  const entries = new Map<string, string>();
  for (const { type, props } of Object.values(page.elements)) {
    if (!type.startsWith('code_') && type !== 'schemaReference') continue;
    if (!Check(MaterialInstanceReferenceSchema, props))
      throw new Error('物料实例只允许引用已安装版本');
    const { materialName: name, materialVersion: version } = props;
    const previous = entries.get(name);
    if (previous !== undefined && previous !== version) throw new Error('同一页面的物料版本冲突');
    entries.set(name, version);
  }
  return [...entries.keys()].sort().map((name) => ({ name, version: entries.get(name)! }));
};
export const syncMaterialImports = (page: OrigamixPageSchema) => {
  const imports = materialImports(page);
  if (imports.length) page.imports = imports;
  else delete page.imports;
};
