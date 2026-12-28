import type { OrigamixPageSchema as Schema } from '@origamix/shared';
import { elementPositions } from './element-tree';

export const removeElement = (schema: Schema, id: string) => {
  const original = elementPositions(schema).get(id);
  const parentId = original?.parentId;
  if (!parentId || !schema.elements[id]) throw new Error('根元素不能删除');
  const removed = new Set<string>();
  const visit = (key: string) => {
    if (removed.has(key)) return;
    removed.add(key);
    (schema.layout.structure[key] ?? []).forEach(visit);
  };
  visit(id);
  const elements = Object.fromEntries(
    Object.entries(schema.elements).filter(([key]) => !removed.has(key)),
  );
  const structure = Object.fromEntries(
    Object.entries(schema.layout.structure)
      .filter(([key]) => !removed.has(key))
      .map(([key, children]) => [key, children.filter((child) => !removed.has(child))]),
  );
  const bindElements = schema.bindElements.filter((binding) => !removed.has(binding.id));
  const removedFlows = new Set(
    schema.bindElements
      .filter((binding) => removed.has(binding.id))
      .map((binding) => binding.flowId),
  );
  const retainedFlows = new Set(bindElements.map((binding) => binding.flowId));
  const flows = Object.fromEntries(
    Object.entries(schema.flows).filter(
      ([flowId]) => !removedFlows.has(flowId) || retainedFlows.has(flowId),
    ),
  );
  const graphs = schema.extensions.flowGraph as Record<string, unknown> | undefined;
  const extensions = graphs
    ? {
        ...schema.extensions,
        flowGraph: Object.fromEntries(
          Object.entries(graphs).filter(([key]) => !removed.has(key.split('::')[0]!)),
        ),
      }
    : schema.extensions;
  return {
    schema: {
      ...schema,
      elements,
      layout: { ...schema.layout, structure },
      flows,
      bindElements,
      extensions,
    },
    operation: {
      elementId: id,
      parentId,
      index: original.index,
      element: { id, ...schema.elements[id]! },
    },
  };
};
