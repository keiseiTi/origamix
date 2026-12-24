export type MaterialLayout = Readonly<{
  display: 'inline' | 'block';
  blockWhen?: Readonly<{ prop: string; values: readonly string[] }>;
}>;

/** Resolve static material props only; never evaluate expressions in the editor. */
export const getMaterialDisplay = (
  layout: MaterialLayout | undefined,
  props: Readonly<Record<string, unknown>>,
): 'inline' | 'block' =>
  layout?.blockWhen?.values.includes(String(props[layout.blockWhen.prop]))
    ? 'block'
    : (layout?.display ?? 'inline');

export const MATERIAL_MANIFEST_FORMAT_VERSION = '1.0' as const;

export type MaterialRole = 'layout' | 'input' | 'display' | 'action' | 'overlay';

export type JsonSchema = Readonly<Record<string, unknown>>;

export type MaterialContextEntry = Readonly<{
  name: string;
  description?: string;
  linkageShow?: readonly Readonly<{ field: string; value?: unknown; isNotEmpty?: boolean }>[];
  params?: readonly Readonly<{ description?: string }>[];
}>;

export type MaterialManifest = Readonly<{
  type: string;
  version: string;
  title: string;
  description: string;
  keywords: readonly string[];
  role: MaterialRole;
  propsSchema: JsonSchema;
  /** Form field value property; defaults to value when fieldName is supported. */
  valueProp?: string;
  defaultProps: Readonly<Record<string, unknown>>;
  acceptsChildren: boolean;
  layout?: MaterialLayout;
  allowedParentTypes?: readonly string[];
  context: Readonly<{
    variables: readonly MaterialContextEntry[];
    /** Runtime setters are independent of readable business values and design-time props. */
    writable?: readonly MaterialContextEntry[];
    /** Public actions that page logic may call. */
    actions: readonly MaterialContextEntry[];
    /** Events emitted by the component, including lifecycle events. */
    events: readonly MaterialContextEntry[];
  }>;
  usage: string;
  constraints: readonly string[];
}>;

export type ValidationMaterialManifest = Pick<
  MaterialManifest,
  | 'type'
  | 'version'
  | 'propsSchema'
  | 'acceptsChildren'
  | 'layout'
  | 'allowedParentTypes'
  | 'context'
> &
  Partial<Pick<MaterialManifest, 'role'>>;

export type MaterialManifestCatalog = Readonly<{
  formatVersion: typeof MATERIAL_MANIFEST_FORMAT_VERSION;
  materialSet: Readonly<{
    id: string;
    version: string;
  }>;
  materials: readonly MaterialManifest[];
}>;

export type AgentMaterialSummary = Pick<
  MaterialManifest,
  | 'type'
  | 'title'
  | 'description'
  | 'role'
  | 'keywords'
  | 'defaultProps'
  | 'acceptsChildren'
  | 'layout'
  | 'allowedParentTypes'
  | 'usage'
  | 'constraints'
>;

export type RuntimeMaterialMetadata = Pick<
  MaterialManifest,
  'context' | 'defaultProps' | 'valueProp'
> &
  Partial<Pick<MaterialManifest, 'role'>>;
export const getMaterialValueProp = (material?: Pick<MaterialManifest, 'valueProp'>) =>
  material?.valueProp ?? 'value';
