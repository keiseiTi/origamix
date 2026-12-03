import type { EditorInstance } from '../interfaces/editor-instance';
import { useEditorStore } from '../session/editor-context';

export const useEditorContext = (): EditorInstance => {
  const editor = useEditorStore((state) => state.editor);
  if (!editor) throw new Error('Editor context is unavailable');
  return editor;
};
