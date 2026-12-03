import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { EditorPublicState } from '../interfaces/editor-instance';
import type { EditorStoreState } from '../session/editor-store';
import { useEditorStore } from '../session/editor-context';

const createPublicProjection = () => {
  let activeElement: EditorPublicState['activeElement'] = null;
  return (state: EditorStoreState): EditorPublicState => {
    const active = state.activeElement;
    if (active?.id !== activeElement?.id || active?.type !== activeElement?.type)
      activeElement = active ? { id: active.id, type: active.type } : null;
    return {
      activeElement,
      canUndo: state.canUndo,
      canRedo: state.canRedo,
      readOnly: state.readOnly,
      mode: state.mode,
    };
  };
};

export const useEditorSelector = <T>(selector: (state: EditorPublicState) => T): T => {
  const [project] = useState(createPublicProjection);
  return useEditorStore(useShallow((state) => selector(project(state))));
};
