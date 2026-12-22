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
const createDrop = (state: EditorStoreState, drag: DragElement, hit: Hit, parentId: string) => {
  const moving = 'material' in drag;
  const material = moving ? drag.material : drag;
  if (!moving && material.block) {
    const siblings = state.schema.layout.structure[parentId] ?? [];
    const index = hit.position
      ? siblings.indexOf(hit.target.id) +
        (hit.position === 'after' || hit.position === 'down' ? 1 : 0)
      : siblings.length;
    const result = instantiateBlock({
      block: material.block.definition,
      parameters: material.block.parameters,
      schema: state.schema,
      parentId: parentId,
      index,
      createId: () => `element-${nanoid()}`,
      createElementId: createEditorElementId,
    });
    return { schema: result.schema, id: result.rootId };
  }
  const result = moving
    ? SchemaUtils.moveElement(state.schema, drag.id, hit.target.id, {
        mode: hit.position ? 'same-level' : 'cross-level',
        position: hit.position,
      })
    : (() => {
        const element = {
          id: createEditorElementId(material.type, (id) =>
            Object.hasOwn(state.schema.elements, id),
          ),
          type: material.type,
          props: structuredClone(material.defaultProps ?? {}),
        };
        return hit.position
          ? SchemaUtils.insertAdjacentElement(state.schema, hit.target.id, element, hit.position)
          : SchemaUtils.insertElement(state.schema, hit.target.id, element);
      })();
  return { schema: result.schema, id: result.operation.elementId };
};
export const applyDrop = (state: EditorStoreState, hit: Hit, delta: DragEndEvent['delta']) => {
  const drag = state.dragElement;
  if (!drag) return;
  const moving = 'material' in drag;
  if (moving && moveAbsolute(state, drag, delta)) return;
  if (moving && drag.id === hit.target.id) return;
  const material = moving ? drag.material : drag;
  const parentId = hit.position
    ? SchemaUtils.getParents(state.schema, hit.target.id)[0]
    : hit.target.id;

  if (!parentId) throw new Error('该物料不允许放入目标容器');
  const parent = requireDropParent(state, material, parentId);
  const { schema, id } = createDrop(state, drag, hit, parentId);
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
