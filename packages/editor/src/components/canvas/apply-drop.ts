import { resolveElementPosition } from '../../schema/element-position';
import type { EditorResolvedPosition } from '../../interfaces/editor-operation';
import { createEditorElementId } from '../../schema/create-editor-element-id';
import { nanoid } from 'nanoid';
import { instantiateBlock } from '@origamix/shared';
import type { DragEndEvent } from '@dnd-kit/core';
import type { EditorStoreState, DragElement } from '../../session/editor-store';
import { SchemaUtils } from '../../schema/schema-utils';
import { requireDropParent } from '../../session/drop-parent';
import type { locateDrop } from './drop-target';
type Hit = NonNullable<ReturnType<typeof locateDrop>>;
const moveAbsolute = (
  state: EditorStoreState,
  drag: Extract<DragElement, { id: string }>,
  delta: DragEndEvent['delta'],
) => {
  const parentId = SchemaUtils.getParents(state.schema, drag.id)[0];
  const parent = parentId && state.schema.elements[parentId];
  const current = state.schema.elements[drag.id];
  if (
    parent &&
    parent.props.layoutMode === 'absolute' &&
    current?.props.layoutPosition === 'absolute'
  ) {
    const frame = state.canvasRoot?.querySelector<HTMLElement>(
      `[data-element-id="${drag.id}"][data-origamix-layout]`,
    );
    const scale =
      frame && frame.offsetWidth ? frame.getBoundingClientRect().width / frame.offsetWidth : 1;
    state.setSchema(
      SchemaUtils.setElementProps(state.schema, drag.id, {
        ...current.props,
        layoutX: Number(current.props.layoutX ?? 0) + delta.x / scale,
        layoutY: Number(current.props.layoutY ?? 0) + delta.y / scale,
      }).schema,
      { source: 'drag' },
    );
    return true;
  }
  return false;
};
const createDropResult = (
  state: EditorStoreState,
  drag: DragElement,
  { parentId, index }: EditorResolvedPosition,
) => {
  const moving = 'material' in drag;
  const material = moving ? drag.material : drag;
  if (!moving && material.block) {
    const result = instantiateBlock({
      block: material.block.definition,
      parameters: material.block.parameters,
      schema: state.schema,
      parentId,
      index,
      createId: () => `element-${nanoid()}`,
      createElementId: createEditorElementId,
    });
    return { schema: result.schema, id: result.rootId };
  }
  if (moving) {
    const result = SchemaUtils.moveElement(state.schema, drag.id, { parentId, index });
    return { schema: result.schema, id: drag.id };
  }
  const id = createEditorElementId(material.type, (key) =>
    Object.hasOwn(state.schema.elements, key),
  );
  const result = SchemaUtils.insertElement(
    state.schema,
    parentId,
    { id, type: material.type, props: material.defaultProps ?? {} },
    index,
  );
  return { schema: result.schema, id };
};

const resolveDropTarget = (state: EditorStoreState, hit: Hit, movingId?: string) => {
  const id = hit.target.id;
  if (!hit.position) return resolveElementPosition(state.schema, { parentId: id }, movingId);
  const after = hit.position === 'after' || hit.position === 'down';
  return resolveElementPosition(state.schema, after ? { afterId: id } : { beforeId: id }, movingId);
};
export const applyDrop = (state: EditorStoreState, hit: Hit, delta: DragEndEvent['delta']) => {
  const drag = state.dragElement;
  if (!drag) return;
  const moving = 'material' in drag;
  if (moving && moveAbsolute(state, drag, delta)) return;
  if (moving && drag.id === hit.target.id) return;
  const material = moving ? drag.material : drag;
  const target = resolveDropTarget(state, hit, moving ? drag.id : undefined);
  const parent = requireDropParent(state, material, target.parentId);
  const { schema, id } = createDropResult(state, drag, target);
  const candidate =
    parent.props.layoutMode === 'absolute'
      ? SchemaUtils.setElementProps(schema, id, {
          layoutPosition: 'absolute',
          layoutX: 16,
          layoutY: 16,
        }).schema
      : schema;
  state.setSchema(candidate, { source: 'drag', ...(moving ? { movedElementId: drag.id } : {}) });
  state.setActiveElement({ id, ...candidate.elements[id]!, material }, 'drag');
};
