import { useShallow } from 'zustand/react/shallow';
import { selectActiveElement } from './selectors';
import type { EditorSession } from './editor-session';
import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import type { StoreApi } from 'zustand/vanilla';
import type { EditorStoreState } from './editor-store';

export type EditorBinding = Pick<EditorSession, 'editor' | 'store' | 'connect' | 'groups'>;
export const EditorSessionContext = createContext<EditorBinding | null>(null);
export const useEditorSession = () => {
  const session = useContext(EditorSessionContext);
  if (!session) throw new Error('Editor session is unavailable');
  return session;
};
export const useEditorStoreApi = (): StoreApi<EditorStoreState> => useEditorSession().store;
export const useEditorStore = <T>(selector: (state: EditorStoreState) => T): T =>
  useStore(useEditorStoreApi(), selector);

export const useActiveElement = () => useEditorStore(useShallow(selectActiveElement));
