import type { OrigamixPageSchema as Schema } from '@origamix/shared';
import { elementPositions, getParents } from './element-tree';

import type { EditorResolvedPosition } from '../interfaces/editor-operation';

type InsertElement = { id: string; type: string; props?: Record<string, unknown> };

const insertAt = (
  schema: Schema,
  parentId: string,
  element: InsertElement,
  index: number,
): Schema => {
  if (!schema.elements[parentId] || Object.hasOwn(schema.elements, element.id))
    throw new Error('无效的插入位置或重复元素');
  const children = [...(schema.layout.structure[parentId] ?? [])];
  children.splice(index, 0, element.id);
  return {
    ...schema,
    elements: {
      ...schema.elements,
      [element.id]: { type: element.type, props: structuredClone(element.props ?? {}) },
    },
    layout: { ...schema.layout, structure: { ...schema.layout.structure, [parentId]: children } },
  };
};

export const insertElement = (
  schema: Schema,
  parentId: string,
  element: InsertElement,
  index = schema.layout.structure[parentId]?.length ?? 0,
) => ({
  schema: insertAt(schema, parentId, element, index),
  operation: { elementId: element.id, parentId, index, element },
});
export const moveElement = (
  schema: Schema,
  id: string,
  { parentId, index }: EditorResolvedPosition,
) => {
  if (id === schema.layout.root || id === parentId || getParents(schema, parentId).includes(id))
    throw new Error('不能移动根元素或放入自身子树');
  const original = elementPositions(schema).get(id);
  const oldParentId = original?.parentId;
  if (!oldParentId || !parentId || !schema.elements[parentId]) throw new Error('无效的移动位置');
  const oldIndex = original.index;
  const structure = {
    ...schema.layout.structure,
    [oldParentId]: schema.layout.structure[oldParentId]!.filter((child) => child !== id),
  };
  const children = [...(structure[parentId] ?? [])];
  children.splice(index, 0, id);
  structure[parentId] = children;
  return {
    schema: { ...schema, layout: { ...schema.layout, structure } },
    operation: {
      elementId: id,
      oldParentId,
      oldIndex,
      newParentId: parentId,
      newIndex: index,
      mode: parentId === oldParentId ? 'same-level' : 'cross-level',
    },
  };
};

export const setElementProps = (schema: Schema, id: string, props: Record<string, unknown>) => {
  const element = schema.elements[id];
  if (!element) throw new Error('元素不存在');
  return {
    schema: {
      ...schema,
      elements: { ...schema.elements, [id]: { ...element, props: { ...element.props, ...props } } },
    },
    operation: { elementId: id, props, oldProps: element.props },
  };
};
