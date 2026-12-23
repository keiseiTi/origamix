import { useStore } from 'zustand';
import type { EditorProps } from './interfaces/editor';
import { EditorView } from './editor-view';
import { TooltipProvider } from '@origamix/ui';
import { getEditorSession } from './session/editor-session';
import { EditorSessionProvider } from './session/editor-session-provider';

export const Editor = ({ editor, children, classNames }: EditorProps): React.JSX.Element => {
  const session = getEditorSession(editor);
  const theme = useStore(session.store, (state) => state.theme);

  if (session.error !== undefined)
    return (
      <div
        role='alert'
        className='grid min-h-0 flex-1 place-content-center p-4 text-sm text-destructive'
      >
        无法打开编辑器：{session.error}
      </div>
    );

  return (
    <div
      className={`origamix-ui relative flex min-h-0 flex-1 flex-col border-t bg-white! dark:bg-zinc-950 ${theme === 'dark' ? 'dark' : ''} ${classNames ?? ''}`}
    >
      <TooltipProvider>
        <EditorSessionProvider session={session}>
          {children ?? <EditorView />}
        </EditorSessionProvider>
      </TooltipProvider>
    </div>
  );
};
