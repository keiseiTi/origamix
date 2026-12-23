import { useLayoutEffect, useState } from 'react';
import type { CreateEditorOptions } from '../interfaces/editor';
import { createEditorSession } from '../session/editor-session';

export const useEditor = (options: CreateEditorOptions) => {
  const [session] = useState(() => createEditorSession(options));

  useLayoutEffect(() => {
    session.updateOptions(options);
  }, [session, options]);

  return session.editor;
};
