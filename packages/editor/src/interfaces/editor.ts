import type { ReactNode } from 'react';
import type { EditorPlugin } from './plugin';
import type { Material } from './material';
import { type MaterialManifestCatalog, type OrigamixPageSchema } from '@origamix/shared';

export type EditorTheme = 'light' | 'dark';
export type EditorMode = 'view' | 'logic';

/** Supplied by App after resolving the project's material set. No loader or concrete family here. */
export type EditorMaterialRegistration = Readonly<{
  catalog: MaterialManifestCatalog;
  blocks?: readonly import('@origamix/shared').BlockDefinition[];
  plugins?: readonly EditorPlugin[];
  groups: readonly Readonly<{ title: string; children: readonly Material[] }>[];
  rootMaterials?: readonly Material[];
}>;

/** Host-controlled element picking for search, annotations or clarification. */
export type EditorTargetSelection = Readonly<{
  candidates: readonly Readonly<{ elementId: string; label: string }>[];
  highlightedElementId?: string | null;
  disabled?: boolean;
  onSelect: (elementId: string) => void;
}>;

export interface CreateEditorOptions {
  plugins?: readonly EditorPlugin[];
  pageNavigation?: import('@origamix/shared').PageNavigationMetadata;
  beforeViewChange?: (mode: EditorMode) => Promise<void> | void;
  onViewChange?: (mode: EditorMode) => void;
  initialMode?: EditorMode;
  initialSchema: OrigamixPageSchema;
  materials: EditorMaterialRegistration;
  theme?: EditorTheme;
  onChange?: (schema: OrigamixPageSchema, context: { mode: EditorMode }) => void;
  readOnly?: boolean;
  validateSchema?: (schema: OrigamixPageSchema) => void;
  readOnlyMessage?: string;
  targetSelection?: EditorTargetSelection;
}

export interface EditorProps {
  editor: import('./editor-instance').EditorInstance;
  /** Host layout inside the editor context. Omit to render the default surface. */
  children?: ReactNode;
  classNames?: string;
}
