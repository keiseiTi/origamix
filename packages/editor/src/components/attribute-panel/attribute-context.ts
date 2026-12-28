import type { OrigamixPageSchema as Schema } from '@origamix/shared';
import type { Material } from '../../interfaces/material';
import { isVisible } from './attribute-rules';
import { getParents } from '../../schema/element-tree';

export const resolveAttributeEvents = (
  schema: Schema,
  selectedId: string | undefined,
  material: Material | undefined,
  values: Record<string, unknown>,
) => {
  const allEvents = material?.contextConfig?.events;
  const events = allEvents?.filter((event) =>
    isVisible(event, { ...material?.defaultProps, ...values }),
  );
  const hiddenBindings = allEvents?.filter(
    (event) =>
      !events?.includes(event) &&
      schema.bindElements?.some(
        (binding) => binding.id === selectedId && binding.event === event.name,
      ),
  );
  return { events, hiddenBindings };
};

export const resolveTabFields = (schema: Schema, ancestorIds: string[]) => {
  const parentTabsId = ancestorIds.find((id) => schema.elements[id]?.type === 'tabs');
  const tabItems =
    parentTabsId && Array.isArray(schema.elements[parentTabsId]?.props?.items)
      ? (schema.elements[parentTabsId]!.props.items as { key: string; label: string }[])
      : [];
  if (!parentTabsId) return [];
  return [
    {
      field: 'tabKey',
      required: false,
      label: '所属页签',
      uiType: 'select',
      props: {
        options: tabItems.map((item) => ({ label: item.label, value: item.key })),
      },
    },
  ];
};

export const collectFields = (schema: Schema, elementId: string) =>
  Object.entries(schema.elements).flatMap(([id, element]) => {
    const { fieldName, fieldLabel } = element.props ?? {};
    if (typeof fieldName !== 'string' || !fieldName || !getParents(schema, id).includes(elementId))
      return [];
    return [{ name: fieldName, label: String(fieldLabel || fieldName) }];
  });
