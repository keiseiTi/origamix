import type { EditorStoreState } from './editor-store';
import type { Material } from '../interfaces/material';
export const requireDropParent = (
  state: EditorStoreState,
  material: Material,
  parentId: string,
) => {
  const parent = state.schema.elements[parentId];
  const parentMaterial = state.materials.find((item) => item.type === parent?.type);
  if (
    !parent ||
    !parentMaterial?.acceptsChildren ||
    (material.dropTypes && !material.dropTypes.includes(parent.type))
  )
    throw new Error('该物料不允许放入目标容器');
  return parent;
};
