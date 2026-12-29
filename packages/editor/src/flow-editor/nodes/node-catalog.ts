import { flowNodeManifests, getFlowNodeManifest } from '@origamix/shared';

export const nodeKinds = flowNodeManifests.filter((node) => node.type !== 'start');

/** Each insertion owns its nested drafts; never mutate the shared catalog. */
export const defaultNodeProps = (type: string, application = false): Record<string, unknown> =>
  application && type === 'setGlobalVariable'
    ? { setters: [{ scope: 'app', name: '', value: { type: 'null', value: null } }] }
    : structuredClone(getFlowNodeManifest(type)?.defaultProps ?? {});

export const getNodePropertySchema = (type: string, field: string): Record<string, unknown> => {
  const schema = getFlowNodeManifest(type)?.propsSchema;
  return (
    schema?.properties?.[field] ??
    schema?.anyOf?.find(
      (variant: { properties?: Record<string, unknown> }) => variant.properties?.[field],
    )?.properties[field] ??
    {}
  );
};

export const getNodePropertyChoices = (type: string, field: string): string[] => {
  const schema = getNodePropertySchema(type, field);
  const variants = Array.isArray(schema.anyOf) ? schema.anyOf : [];
  return variants.flatMap((item: Record<string, unknown>) =>
    typeof item.const === 'string' ? [item.const] : [],
  );
};
