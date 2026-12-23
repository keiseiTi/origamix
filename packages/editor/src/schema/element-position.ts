import type { OrigamixPageSchema as Schema } from '@origamix/shared';
import type { EditorElementPosition, EditorResolvedPosition } from '../interfaces/editor-operation';
import { elementPositions } from './element-tree';

// Indices describe the final list, after removing the moving element.
export const resolveElementPosition = (
  schema: Schema,
  input: EditorElementPosition,
  movingId?: string,
): EditorResolvedPosition => {
  const positions = elementPositions(schema);
  const moving = movingId ? positions.get(movingId) : undefined;
  if ('parentId' in input) {
    const { parentId } = input;
    const length =
      (schema.layout.structure[parentId]?.length ?? 0) - (moving?.parentId === parentId ? 1 : 0);
    const index = input.index ?? length;
    if (!Number.isInteger(index) || index < 0 || index > length) throw new Error('无效的插入索引');
    return { parentId, index };
  }
  const targetId = 'beforeId' in input ? input.beforeId : input.afterId;
  if (targetId === movingId || !schema.elements[targetId]) throw new Error('无效的目标元素');
  const target = positions.get(targetId);
  if (!target) throw new Error('根元素不允许同级插入');
  const shifted = moving?.parentId === target.parentId && moving.index < target.index;
  const targetIndex = shifted ? target.index - 1 : target.index;
  return { parentId: target.parentId, index: 'afterId' in input ? targetIndex + 1 : targetIndex };
};
