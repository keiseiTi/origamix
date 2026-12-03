import { useStore } from 'zustand';
import type { EditorProps } from './interfaces/editor';
import { EditorScope } from './editor-scope';
import { EditorSurface } from './editor-surface';
import { getEditorDocument } from './session/editor-document';

export const Editor = ({ editor, children, classNames }: EditorProps): React.JSX.Element => {
  const { store } = getEditorDocument(editor);
  const theme = useStore(store, (state) => state.theme);
  return (
    <div
      className={`origamix-ui relative flex min-h-0 flex-1 flex-col border-t bg-white dark:bg-zinc-950 ${theme === 'dark' ? 'dark' : ''} ${classNames ?? ''}`}
    >
      <EditorScope editor={editor}>{children ?? <EditorSurface />}</EditorScope>
    </div>
  );
};
