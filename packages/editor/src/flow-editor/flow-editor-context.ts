import { createContext, useContext } from 'react';
import type {
  OrigamixPageSchema as Schema,
  MaterialManifest,
  PageNavigationMetadata,
} from '@origamix/shared';
import type { Material } from '../interfaces/material';

/** Internal view contract; the parent Editor owns the engine and edit session. */
export interface FlowEditorSession {
  application?: boolean;
  activeFlowId?: string;
  theme?: 'dark' | 'light';
  pageNavigation?: PageNavigationMetadata;
  schema: Schema;
  materials: readonly Pick<Material, 'type' | 'title' | 'contextConfig' | 'editorConfig'>[];
  catalog: readonly MaterialManifest[];
  onChange: (schema: Schema) => Schema;
  history: { canUndo: boolean; canRedo: boolean; undo: () => void; redo: () => void };
}
export const FlowEditorSessionContext = createContext<FlowEditorSession | null>(null);
export const useFlowEditorSession = (): FlowEditorSession => {
  const session = useContext(FlowEditorSessionContext);
  if (!session) throw new Error('FlowEditor requires an editor session');
  return session;
};
