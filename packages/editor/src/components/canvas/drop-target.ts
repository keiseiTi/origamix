import type { DragOverEvent, DragEndEvent } from '@dnd-kit/core';
import type { EditorStoreState, InsertPosition } from '../../session/editor-store';
import type { Material } from '../../interfaces/material';
import { getInsertionAxis } from './layout-axis';

const dropPosition = (
  rect: NonNullable<DragOverEvent['over']>['rect'],
  point: { x: number; y: number },
  vertical: boolean,
  container: boolean,
  root: boolean,
): InsertPosition['position'] | undefined => {
  const size = vertical ? rect.height : rect.width;
  const offset = vertical ? point.y - rect.top : point.x - rect.left;
  if (container) {
    const edge = Math.min(12, size / 4);
    if (root || (offset >= edge && offset <= size - edge)) return undefined;
  }
  return offset < size / 2 ? (vertical ? 'up' : 'before') : vertical ? 'down' : 'after';
};

export const locateDrop = (state: EditorStoreState, event: DragOverEvent | DragEndEvent) => {
  const { over } = event;

  const target = over?.data.current as { id: string; material: Material } | undefined;
  if (!over || !target || !state.schema.elements[target.id]) return null;
  const drag = state.dragElement;
  const draggedMaterial = drag && ('material' in drag ? drag.material : drag);
  if (draggedMaterial?.editorConfig?.presentation === 'overlay') {
    const rootId = state.schema.layout.root;
    const material = state.materials.find(
      (item) => item.type === state.schema.elements[rootId]?.type,
    );
    return material ? { target: { id: rootId, material }, position: undefined } : null;
  }
  const translated = event.active.rect.current.translated;
  const activation = event.activatorEvent;
  const point =
    'clientX' in activation && 'clientY' in activation
      ? {
          x: Number(activation.clientX) + event.delta.x,
          y: Number(activation.clientY) + event.delta.y,
        }
      : {
          x: (translated?.left ?? over.rect.left) + (translated?.width ?? 0) / 2,
          y: (translated?.top ?? over.rect.top) + (translated?.height ?? 0) / 2,
        };
  const dragged = drag
    ? 'material' in drag
      ? { material: drag.material, props: state.schema.elements[drag.id]?.props ?? {} }
      : { material: drag, props: drag.defaultProps ?? {} }
    : undefined;
  const vertical =
    getInsertionAxis(state.schema, state.materials, target.id, state.canvasRoot, dragged) ===
    'vertical';

  return {
    target,
    position: dropPosition(
      over.rect,
      point,
      vertical,
      Boolean(target.material.acceptsChildren),
      target.id === state.schema.layout.root,
    ),
  };
};
