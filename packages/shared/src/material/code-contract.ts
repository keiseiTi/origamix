import { Type, type Static } from '@sinclair/typebox';
import type { MaterialManifest } from './material-manifest.ts';

const field = Type.String({
  pattern:
    '^(?!om_|layout[A-Z]|source$|tsx$|__proto__$|constructor$|prototype$|key$|ref$|children$|init$|bundle$|css$|settings$|materialName$|materialVersion$|height$|alias$|fieldName$|fieldLabel$|fieldRequired$|fieldRules$|fieldTooltip$|tabKey$|registerActions$|publishState$)[a-zA-Z][a-zA-Z0-9_]{0,63}$',
});
const names = Type.Array(field, { maxItems: 64, uniqueItems: true });
export const CodeContractSchema = Type.Object(
  {
    props: Type.Record(
      field,
      Type.Union(['string', 'number', 'boolean', 'object', 'array'].map((t) => Type.Literal(t))),
      { additionalProperties: false, maxProperties: 64 },
    ),
    state: names,
    writable: names,
    events: names,
    actions: names,
    editorConfig: Type.Array(
      Type.Object(
        { field, label: Type.String({ minLength: 1, maxLength: 64 }) },
        { additionalProperties: false },
      ),
      { maxItems: 64 },
    ),
    formField: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type CodeContract = Static<typeof CodeContractSchema>;
export const validContract = (contract: CodeContract, settings: Record<string, unknown>) => {
  const { state, writable, actions, events, props, editorConfig, formField } = contract;
  const keys = Object.keys(props);
  const exposed = [...keys, ...events, ...actions];
  return (
    new Set(exposed).size === exposed.length &&
    state.every((k) => keys.includes(k)) &&
    writable.every((k) => state.includes(k)) &&
    (!formField || (writable.includes('value') && events.includes('onChange'))) &&
    new Set(editorConfig.map((c) => c.field)).size === editorConfig.length &&
    editorConfig.every(
      (c) => keys.includes(c.field) && ['string', 'number', 'boolean'].includes(props[c.field]!),
    ) &&
    Object.entries(settings).every(
      ([k, v]) =>
        keys.includes(k) && v !== null && props[k] === (Array.isArray(v) ? 'array' : typeof v),
    )
  );
};
export const codeType = (m: { name: string; version: string }) =>
  'code_' + m.name + '_' + Array.from(m.version, (c) => c.charCodeAt(0).toString(16)).join('');
export const codeManifest = (
  base: MaterialManifest,
  item: {
    name: string;
    version: string;
    title: string;
    description: string;
    contract?: CodeContract;
  },
): MaterialManifest => {
  const c = item.contract;
  const describe = (name: string) => ({ name, description: name });
  const properties = { ...(base.propsSchema.properties as Record<string, unknown>) };
  if (!c?.formField)
    for (const field of ['fieldName', 'fieldLabel', 'fieldRequired', 'fieldTooltip', 'fieldRules'])
      delete properties[field];
  for (const [key, type] of Object.entries(c?.props ?? {})) {
    if (Object.hasOwn(properties, key)) throw Error('自定义属性与系统字段冲突：' + key);
    properties[key] = { type };
  }
  return {
    ...base,
    type: codeType(item),
    title: item.title,
    description: item.description,
    role: c?.formField ? 'input' : 'display',
    propsSchema: { ...base.propsSchema, properties },
    context: {
      variables: (c?.state ?? []).map(describe),
      writable: (c?.writable ?? []).map(describe),
      actions: (c?.actions ?? []).map(describe),
      events: [
        { name: 'init', description: '初始化' },
        ...(c?.events ?? []).map((name) => ({
          ...describe(name),
          params: [{ description: 'event.payload' }],
        })),
      ],
    },
  };
};
