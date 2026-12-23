import type { EditorPlugin } from '../interfaces/plugin';
import { createStore } from 'zustand/vanilla';
import type { OrigamixPageSchema } from '@origamix/shared';
import { historyPlugin } from '../plugins/history-plugin';
import { createDocumentSlice, type DocumentState } from '../core/editor-core';
import { createOverlayResolver } from './overlay-state';
import type {
  CreateEditorOptions,
  EditorMode,
  EditorTheme,
  EditorTargetSelection,
} from '../interfaces/editor';
import type { MaterialManifest } from '@origamix/shared';
import type { Material } from '../interfaces/material';

export type ActiveElement = {
  id: string;
  type: string;
  props: Record<string, unknown>;
  material: Material;
};
export type DragElement =
  Material | { id: string; props: Record<string, unknown>; material: Material };
export type InsertPosition = { id: string; position: 'before' | 'after' | 'up' | 'down' };
export interface EditorEnvironment extends Pick<DocumentState, 'readOnly' | 'validateSchema'> {
  plugins: readonly EditorPlugin[] | undefined;
  theme: EditorTheme;
  materialCatalog: readonly MaterialManifest[];
  blocks: readonly import('../interfaces/editor').EditorBlock[];
  rootMaterialTypes: readonly string[];
  targetSelection: EditorTargetSelection | undefined;

  mode: EditorMode;
  pageNavigation?: CreateEditorOptions['pageNavigation'];
  readOnlyMessage?: string;
}
export interface EditorStoreState extends EditorEnvironment, DocumentState {
  canvasRoot: HTMLElement | null;
  setCanvasRoot: (root: HTMLElement | null) => void;
  materials: Material[];
  materialByType: ReadonlyMap<string, Material>;

  dragElement: DragElement | null;
  insertPosition: InsertPosition | null;
  openOverlayIds: string[];
  closeOverlay: (id: string) => void;
  setDragElement: (element: DragElement | null) => void;
  setInsertPosition: (position: InsertPosition | null) => void;
}

// Core publishes document, history and overlay changes in one synchronous update.
export const createEditorStore = (
  schema: OrigamixPageSchema,
  materials: Material[],
  limit = 100,
  environment: Partial<EditorEnvironment> = {},
) => {
  const materialByType = new Map(materials.map((material) => [material.type, material]));
  const resolveOverlays = createOverlayResolver(materialByType);
  return createStore<EditorStoreState>((set, get) => ({
    ...createDocumentSlice(schema, [...materialByType.keys()], limit, get, (update, reason) => {
      const current = get();
      const openOverlayIds = resolveOverlays(current, update, reason);
      set({ ...update, openOverlayIds });
    }),
    theme: 'light',
    materialCatalog: [],
    blocks: [],
    rootMaterialTypes: [],
    targetSelection: undefined,
    mode: 'view',
    ...environment,
    plugins: [historyPlugin, ...(environment.plugins ?? [])],

    materials,
    materialByType,
    canvasRoot: null,
    setCanvasRoot: (canvasRoot) => set({ canvasRoot }),

    openOverlayIds: [],
    closeOverlay: (id) =>
      set((state) => {
        const index = state.openOverlayIds.indexOf(id);
        return index < 0 ? state : { openOverlayIds: state.openOverlayIds.slice(0, index) };
      }),
    dragElement: null,
    insertPosition: null,
    setDragElement: (dragElement) => set({ dragElement }),
    setInsertPosition: (insertPosition) => set({ insertPosition }),
  }));
};
