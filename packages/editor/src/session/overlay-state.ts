import type { OrigamixPageSchema } from '@origamix/shared';
import type { Material } from '../interfaces/material';
import { getParents } from '../schema/element-tree';

import type { DocumentUpdate, DocumentState } from '../core/editor-core';
type OverlayState = Pick<DocumentState, 'schema'> & { openOverlayIds: string[] };
export const createOverlayResolver = (byType: ReadonlyMap<string, Material>) => {
  const isOverlay = (schema: OrigamixPageSchema, id: string) => {
    const element = schema.elements[id];
    return element && byType.get(element.type)?.editorConfig?.presentation === 'overlay';
  };
  const overlayPath = (schema: OrigamixPageSchema, id: string) =>
    [...getParents(schema, id).reverse(), id].filter((key) => isOverlay(schema, key));

  return (current: OverlayState, update: DocumentUpdate, reason: 'document' | 'selection') => {
    const schema = update.schema ?? current.schema;
    const id = update.selectedId;
    if (reason === 'selection') return id ? overlayPath(schema, id) : [];
    // Keep a manually closed overlay closed until the selected element moves to a different overlay.
    if (id) {
      const path = overlayPath(schema, id);
      const prior = overlayPath(current.schema, id);
      if (path.length !== prior.length || path.some((key, i) => key !== prior[i])) return path;
    }
    return current.openOverlayIds.filter((key) => isOverlay(schema, key));
  };
};
