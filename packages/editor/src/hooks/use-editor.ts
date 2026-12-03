import { useLayoutEffect, useState } from 'react';
import type { CreateEditorOptions } from '../interfaces/editor';
import { createEditorDocument } from '../session/editor-document';

export const useEditor = (options: CreateEditorOptions) => {
  const [document] = useState(() => createEditorDocument(options));

  useLayoutEffect(() => {
    document.updateOptions(options);
  }, [document, options]);

  return document.editor;
};
