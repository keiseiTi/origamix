import type { OrigamixPageSchema } from '@origamix/shared';
import type { Material } from '../interfaces/material';
import { getParents } from '../schema/element-tree';

type DocumentSnapshot = { schema: OrigamixPageSchema; selectedId: string | null };
export const createDocumentProjection = (byType: ReadonlyMap<string, Material>) => {
  const isOverlay = (schema: OrigamixPageSchema, id: string) => {
    const element = schema.elements[id];
    return element && byType.get(element.type)?.editorConfig?.presentation === 'overlay';
  };
  const overlayPath = (schema: OrigamixPageSchema, id: string) =>
    [...getParents(schema, id).reverse(), id].filter((key) => isOverlay(schema, key));

  // Preserve manually closed overlays until selection or overlay ancestry changes.
  return (
    next: DocumentSnapshot,
    previous: DocumentSnapshot,
    openIds: string[],
    explicitSelection: boolean,
  ) => {
    const id = next.selectedId;
    const element = id ? next.schema.elements[id] : undefined;
    const material = element && byType.get(element.type);
    const activeElement = id && element && material ? { id, ...element, material } : null;
    let openOverlayIds = openIds.filter((key) => isOverlay(next.schema, key));
    if (activeElement) {
      const path = overlayPath(next.schema, activeElement.id);
      const prior = !explicitSelection ? overlayPath(previous.schema, activeElement.id) : [];
      if (
        explicitSelection ||
        path.length !== prior.length ||
        path.some((key, index) => key !== prior[index])
      )
        openOverlayIds = path;
    } else if (explicitSelection) openOverlayIds = [];

    return { activeElement, openOverlayIds };
  };
};
