import { resolveElementPosition } from '../schema/element-position';
import { requireDropParent } from './drop-parent';
import { createEditorElementId } from '../schema/create-editor-element-id';
import type { EditorStoreState } from './editor-store';
import type { EditorElementPosition, EditorOperations } from '../interfaces/editor-operation';
import { editorSnapshot } from '../core/editor-snapshots';
import { SchemaUtils } from '../schema/schema-utils';

/** All mutations return through the session's validated history/Working callback path. */
export const createEditorOperations = (
  read: () => EditorStoreState,
  write: () => EditorStoreState,
  beforeSelect?: () => void,
): Omit<EditorOperations, 'on'> => {
  const element = (id: string) => {
    const value = read().schema.elements[id];
    return value ? editorSnapshot({ id, ...value }) : undefined;
  };

  const resolvePlacement = (
    state: EditorStoreState,
    materialType: string,
    input: EditorElementPosition,
    movingId?: string,
  ) => {
    const material = state.materialByType.get(materialType);
    if (!material) throw new Error('未知物料');
    const target =
      material.editorConfig?.presentation === 'overlay'
        ? { parentId: state.schema.layout.root }
        : input;
    const position = resolveElementPosition(state.schema, target, movingId);
    requireDropParent(state, material, position.parentId);
    return { position, material };
  };

  return {
    getSchema: () => editorSnapshot(read().schema),
    getElement: element,
    getMaterial: (type) => {
      const material = read().materialByType.get(type);
      return material ? editorSnapshot(material) : undefined;
    },
    getParent: (id) => {
      const parent = SchemaUtils.getParents(read().schema, id)[0];
      return parent ? element(parent) : undefined;
    },
    getAncestors: (id) =>
      SchemaUtils.getParents(read().schema, id).map((parent) => element(parent)!),
    getSelectedElement: () => {
      const id = read().activeElement?.id;
      return id ? element(id)! : null;
    },
    insertElement: ({ materialType, props, position }) => {
      const state = write();
      if (state.rootMaterialTypes.includes(materialType)) throw new Error('根物料不能重复插入');
      const { position: target, material } = resolvePlacement(state, materialType, position);
      const id = createEditorElementId(materialType, (id) =>
        Object.hasOwn(state.schema.elements, id),
      );
      const result = SchemaUtils.insertElement(
        state.schema,
        target.parentId,
        {
          id,
          type: materialType,
          props: structuredClone({ ...material.defaultProps, ...props }),
        },
        target.index,
      );
      state.setSchema(result.schema, { source: 'plugin' });
      return id;
    },
    moveElement: ({ elementId, position }) => {
      const state = write();
      const current = state.schema.elements[elementId];
      if (!current) throw new Error('元素不存在');
      const { position: target } = resolvePlacement(state, current.type, position, elementId);
      const result = SchemaUtils.moveElement(state.schema, elementId, target);
      state.setSchema(result.schema, { source: 'plugin', movedElementId: elementId });
    },
    removeElement: (id) => {
      const state = write();
      state.setSchema(SchemaUtils.removeElement(state.schema, id).schema, { source: 'plugin' });
    },
    updateElementProps: (id, props) => {
      const state = write();
      state.setSchema(
        SchemaUtils.setElementProps(state.schema, id, structuredClone(props)).schema,
        { source: 'plugin' },
      );
    },
    removeElementProps: (id, fields) => {
      const state = write();
      const current = state.schema.elements[id];
      if (!current) throw new Error('元素不存在');
      const props = Object.fromEntries(
        Object.entries(current.props).filter(([key]) => !fields.includes(key)),
      );
      state.setSchema(
        { ...state.schema, elements: { ...state.schema.elements, [id]: { ...current, props } } },
        { source: 'plugin' },
      );
    },
    selectElement: (id) => {
      beforeSelect?.();
      const state = read();
      if (id === null) {
        state.setActiveElement(null, 'plugin');
        return;
      }
      const current = state.schema.elements[id];
      const material = current && state.materialByType.get(current.type);
      if (!current || !material) throw new Error('元素或物料不存在');
      state.setActiveElement({ id, ...current, material }, 'plugin');
    },
  };
};
