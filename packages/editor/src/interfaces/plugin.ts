import type { EditorEvents, EditorReadonly, EditorChangeSource } from './editor-operation';
import type { ReactNode } from 'react';
import type { MaterialManifest, OrigamixPageSchema } from '@origamix/shared';
import type { Material, PanelConfig } from './material';
import type { EditorInstance } from './editor-instance';

export type EditorPluginRenderContext = Readonly<{
  editor: EditorInstance;
  children: ReactNode;
}>;
/** Read-only snapshots; material identity and component registration stay with the host. */
export type EditorPluginMaterialContext = Readonly<{
  material: Readonly<Material>;
  manifest: MaterialManifest;
}>;
export type EditorPluginMaterialNodeContext = EditorPluginMaterialContext &
  Readonly<{
    editor: EditorInstance;
    elementId: string;
    element: Readonly<OrigamixPageSchema['elements'][string]>;
    /** Nearest parent first. */
    ancestors: readonly Readonly<{
      elementId: string;
      element: Readonly<OrigamixPageSchema['elements'][string]>;
      material: Readonly<Material>;
    }>[];
  }>;
export type EditorPluginMaterialExtension = Readonly<{
  defaultProps?: Readonly<Record<string, unknown>>;
  panels?: readonly PanelConfig[];
}>;
export type EditorPluginMaterialApi = Readonly<{
  /** Additive editor configuration. New persisted fields require a matching published Manifest. */
  extend?: (context: EditorPluginMaterialContext) => EditorPluginMaterialExtension | void;
  /** Receives the panels already composed to the right; return [...panels, extra] to append. */
  getPanels?: (
    context: EditorPluginMaterialNodeContext & Readonly<{ panels: readonly PanelConfig[] }>,
  ) => readonly PanelConfig[];
  /** Design-only material content, inside the kernel-owned selection and drag frame. */
  render?: (
    context: EditorPluginMaterialNodeContext & Readonly<{ children: ReactNode }>,
  ) => ReactNode;
}>;
/** Post-commit observers share the existing immutable event stream. */
export type EditorSchemaEventName = Exclude<keyof EditorEvents, 'selectionChange'>;
export type EditorPluginSchemaContext = Readonly<{
  editor: EditorInstance;
  signal: AbortSignal;
}>;
export type EditorPluginSchemaChange = Readonly<{
  before: EditorReadonly<OrigamixPageSchema>;
  candidate: EditorReadonly<OrigamixPageSchema>;
  source: EditorChangeSource;
}>;
export type EditorPluginSchemaApi = Readonly<{
  /** Synchronous candidate conversion; throwing rejects the entire local edit. */
  beforeChange?: (context: EditorPluginSchemaChange) => EditorReadonly<OrigamixPageSchema> | void;
}> &
  Readonly<{
    [K in EditorSchemaEventName]?: (
      event: EditorEvents[K],
      context: EditorPluginSchemaContext,
    ) => void;
  }>;
export type EditorPlugin = Readonly<{
  id: string;
  setup?: (
    context: Readonly<{ editor: EditorInstance; signal: AbortSignal }>,
  ) => void | (() => void);
  material?: EditorPluginMaterialApi;
  schema?: EditorPluginSchemaApi;
  editor?: Readonly<{
    renderTop?: (context: EditorPluginRenderContext) => ReactNode;
    renderBottom?: (context: EditorPluginRenderContext) => ReactNode;
  }>;
}>;
