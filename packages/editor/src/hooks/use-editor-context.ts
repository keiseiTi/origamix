import type { EditorInstance } from '../interfaces/editor-instance';
import { useEditorSession } from '../session/editor-context';

export const useEditorContext = (): EditorInstance => useEditorSession().editor;
