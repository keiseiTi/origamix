import { TooltipProvider } from '@origamix/ui';
import type { ReactNode } from 'react';
import { useStore } from 'zustand';
import { EditorPageNavigationContext } from './components/flow-editor/flow-editor-context';
import type { EditorInstance } from './interfaces/editor-instance';
import { getEditorDocument } from './session/editor-document';
import { EditorSessionProvider } from './session/editor-session-provider';

export const EditorScope = ({
  editor,
  children,
}: {
  editor: EditorInstance;
  children: ReactNode;
}): React.JSX.Element => {
  const document = getEditorDocument(editor);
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
    <TooltipProvider>
      <EditorPageNavigationContext.Provider value={pageNavigation}>
        <EditorSessionProvider store={document.store} connect={document.connect}>
          {children}
        </EditorSessionProvider>
      </EditorPageNavigationContext.Provider>
    </TooltipProvider>
  );
};
