import { flowNodeManifests, getFlowNodeManifest } from '@origamix/shared';

export const nodeKinds = flowNodeManifests.filter((node) => node.type !== 'start');
export const getNodeDefinition = getFlowNodeManifest;

/** Each insertion owns its nested drafts; never mutate the shared catalog. */
export const defaultNodeProps = (type: string, application = false): Record<string, unknown> =>
  application && type === 'setGlobalVariable'
    ? { setters: [{ scope: 'app', name: '', value: { type: 'null', value: null } }] }
    : structuredClone(getNodeDefinition(type)?.defaultProps ?? {});

export const getNodePropertySchema = (type: string, field: string): Record<string, unknown> =>
  getNodeDefinition(type)?.propsSchema.properties?.[field] ??
  getNodeDefinition(type)?.propsSchema.anyOf?.find(
    (schema: { properties?: Record<string, unknown> }) => schema.properties?.[field],
  )?.properties[field] ??
  {};

export const getNodePropertyChoices = (type: string, field: string): string[] => {
  const schema = getNodePropertySchema(type, field);
  const variants = Array.isArray(schema.anyOf) ? schema.anyOf : [];
  return variants.flatMap((item: Record<string, unknown>) =>
    typeof item.const === 'string' ? [item.const] : [],
  );
};
