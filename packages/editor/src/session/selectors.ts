import type { EditorStoreState, ActiveElement } from './editor-store';
import type { EditorPublicState } from '../interfaces/editor-instance';
export const selectActiveElement = (state: EditorStoreState): ActiveElement | null => {
  const { selectedId: id, schema, materialByType } = state;
  if (!id) return null;
  const element = schema.elements[id];
  const material = element && materialByType.get(element.type);
  return element && material ? { id, ...element, material } : null;
};
export const createPublicProjection = () => {
  let activeElement: EditorPublicState['activeElement'] = null;
  return (state: EditorStoreState): EditorPublicState => {
    const { selectedId: id } = state;
    const type = id ? state.schema.elements[id]?.type : undefined;
    if (id !== activeElement?.id || type !== activeElement?.type)
      activeElement = id && type && state.materialByType.has(type) ? { id, type } : null;
    return {
      activeElement,
      canUndo: state.canUndo,
      canRedo: state.canRedo,
      readOnly: state.readOnly,
      mode: state.mode,
    };
  };
};
