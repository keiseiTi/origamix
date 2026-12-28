import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { EditorPublicState } from '../interfaces/editor-instance';
import { useEditorStore } from '../session/editor-context';
import { createPublicProjection } from '../session/selectors';

export const useEditorSelector = <T>(selector: (state: EditorPublicState) => T): T => {
  const [project] = useState(createPublicProjection);
  return useEditorStore(useShallow((state) => selector(project(state))));
};
