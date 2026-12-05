import { useStore } from 'zustand';
import type { EditorProps } from './interfaces/editor';
import { EditorView } from './editor-view';
import { TooltipProvider } from '@origamix/ui';
import { EditorPageNavigationContext } from './flow-editor/flow-editor-context';
import { getEditorDocument } from './session/editor-document';
import { EditorSessionProvider } from './session/editor-session-provider';

export const Editor = ({ editor, children, classNames }: EditorProps): React.JSX.Element => {
  const document = getEditorDocument(editor);
  const theme = useStore(document.store, (state) => state.theme);

  const pageNavigation = useStore(document.store, (state) => state.pageNavigation);
  if (!document.assembly)
    return (
      <div
        role='alert'
        className='grid min-h-0 flex-1 place-content-center p-4 text-sm text-destructive'
      >
        无法打开编辑器：{document.error}
      </div>
    );

  return (
    <div
      className={`origamix-ui relative flex min-h-0 flex-1 flex-col border-t bg-white! dark:bg-zinc-950 ${theme === 'dark' ? 'dark' : ''} ${classNames ?? ''}`}
    >
      <TooltipProvider>
        <EditorPageNavigationContext.Provider value={pageNavigation}>
          <EditorSessionProvider store={document.store} connect={document.connect}>
            {children ?? <EditorView />}
          </EditorSessionProvider>
        </EditorPageNavigationContext.Provider>
      </TooltipProvider>
    </div>
  );
};
