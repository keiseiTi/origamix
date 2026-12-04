import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import type { StoreApi } from 'zustand/vanilla';
import type { EditorStoreState } from './editor-store';

export const EditorSessionContext = createContext<StoreApi<EditorStoreState> | null>(null);

export const useEditorStoreApi = (): StoreApi<EditorStoreState> => {
  const store = useContext(EditorSessionContext);
  if (!store) throw new Error('Editor session is unavailable');
  return store;
};

export const useEditorStore = <T>(selector: (state: EditorStoreState) => T): T =>
  useStore(useEditorStoreApi(), selector);
