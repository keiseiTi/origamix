import type { OrigamixPageSchema } from '@origamix/shared';
import type { EditorOperations } from './editor-operation';
import type { EditorMode } from './editor';

export interface EditorInstance extends EditorOperations {
  undo: () => void;
  redo: () => void;
  setSchema: (schema: OrigamixPageSchema) => void;
  setMode: (mode: EditorMode) => Promise<void>;
}

export type EditorPublicState = Readonly<{
  canUndo: boolean;
  canRedo: boolean;
  activeElement: Readonly<{ id: string; type: string }> | null;
  readOnly: boolean;
  mode: EditorMode;
}>;
