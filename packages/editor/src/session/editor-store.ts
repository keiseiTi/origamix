import type { EditorPlugin } from '../interfaces/plugin';
import { createStore } from 'zustand/vanilla';
import type { OrigamixPageSchema } from '@origamix/shared';
import { historyPlugin } from '../plugins/history-plugin';
import { createEditorCore } from '../core/editor-core';
import type { EditorChangeOptions, EditorOperations } from '../interfaces/editor-operation';
import { createDocumentProjection } from './document-projection';
import type { EditorInstance } from '../interfaces/editor-instance';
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
  parents?: ActiveElement[];
};
export type DragElement =
  Material | { id: string; props: Record<string, unknown>; material: Material };
export type InsertPosition = { id: string; position: 'before' | 'after' | 'up' | 'down' };
export interface EditorEnvironment {
  plugins: readonly EditorPlugin[] | undefined;
  theme: EditorTheme;
  materialCatalog: readonly MaterialManifest[];
  blocks: readonly import('../interfaces/editor').EditorBlock[];
  rootMaterialTypes: readonly string[];
  targetSelection: EditorTargetSelection | undefined;
  readOnly: boolean;
  validateSchema?: (schema: OrigamixPageSchema) => void;
  editor: EditorInstance | undefined;
  mode: EditorMode;
  pageNavigation?: CreateEditorOptions['pageNavigation'];
  readOnlyMessage?: string;
}
export interface EditorStoreState extends EditorEnvironment {
  schema: OrigamixPageSchema;
  transformSchema?: ReturnType<typeof import('../plugins/schema-plugins').createSchemaTransform>;
  canvasRoot: HTMLElement | null;
  setCanvasRoot: (root: HTMLElement | null) => void;
  materials: Material[];
  materialByType: ReadonlyMap<string, Material>;
  activeElement: ActiveElement | null;
  dragElement: DragElement | null;
  insertPosition: InsertPosition | null;
  openOverlayIds: string[];
  closeOverlay: (id: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  on: EditorOperations['on'];
  onCommit: (listener: () => void) => () => void;
  assertCanMutate: () => void;
  setSchema: (schema: OrigamixPageSchema, options?: EditorChangeOptions) => void;
  setActiveElement: (element: ActiveElement | null, source?: EditorChangeOptions['source']) => void;
  setDragElement: (element: DragElement | null) => void;
  setInsertPosition: (position: InsertPosition | null) => void;
  undo: () => void;
  redo: () => void;
}

/** Each mounted provider owns its draft projection and complete document history. */
export const createEditorStore = (
  schema: OrigamixPageSchema,
  materials: Material[],
  limit = 100,
  environment: Partial<EditorEnvironment> = {},
) => {
  const core = createEditorCore(
    schema,
    materials.map(({ type }) => type),
    limit,
    {
      readOnly: environment.readOnly ?? false,
      validateSchema: environment.validateSchema,
    },
  );
  const document = core.getState();
  const materialByType = new Map(materials.map((material) => [material.type, material]));
  const pendingSelection: { value?: ActiveElement | null } = {};

  const store = createStore<EditorStoreState>((set) => ({
    theme: 'light',
    materialCatalog: [],
    blocks: [],
    rootMaterialTypes: [],
    targetSelection: undefined,
    readOnly: document.readOnly,
    editor: undefined,
    mode: 'view',
    ...environment,
    plugins: [historyPlugin, ...(environment.plugins ?? [])],
    schema: document.schema,
    materials,
    materialByType,
    canvasRoot: null,
    setCanvasRoot: (canvasRoot) => set({ canvasRoot }),
    activeElement: null,
    openOverlayIds: [],
    closeOverlay: (id) =>
      set((state) => {
        const index = state.openOverlayIds.indexOf(id);
        return index < 0 ? {} : { openOverlayIds: state.openOverlayIds.slice(0, index) };
      }),
    dragElement: null,
    insertPosition: null,
    canUndo: false,
    canRedo: false,
    on: document.on,
    onCommit: document.onCommit,
    assertCanMutate: document.assertCanMutate,
    setSchema: document.setSchema,
    undo: document.undo,
    redo: document.redo,
    setActiveElement: (activeElement, source = 'canvas') => {
      pendingSelection.value = activeElement;
      try {
        core.getState().select(activeElement?.id ?? null, source);
      } finally {
        delete pendingSelection.value;
      }
    },
    setDragElement: (dragElement) => set({ dragElement }),
    setInsertPosition: (insertPosition) => set({ insertPosition }),
  }));

  const projectDocument = createDocumentProjection(materialByType);
  core.subscribe((next, previous) => {
    const selection = pendingSelection.value;
    if (next.schema === previous.schema && selection === undefined) return;
    const current = store.getState();
    store.setState({
      schema: next.schema,
      ...projectDocument(next, previous, current.openOverlayIds, selection !== undefined),
      canUndo: next.canUndo,
      canRedo: next.canRedo,
    });
  });

  store.subscribe((next, previous) => {
    if (next.readOnly !== previous.readOnly || next.transformSchema !== previous.transformSchema)
      core.setState({ readOnly: next.readOnly, transformSchema: next.transformSchema });
  });

  return store;
};
