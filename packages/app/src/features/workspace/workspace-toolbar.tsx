import { useState } from 'react';
import { ModeTools } from './toolbar/mode-tools';
import { ViewportTools } from './toolbar/viewport-tools';
import { HistoryTools } from './toolbar/history-tools';
import { PageToolbarShell, type PageToolbarSharedProps } from './page-toolbar';
import { EditorToolDialog, type EditorTool } from './editor-tool-dialog';

export const WorkspaceToolbar = ({
  viewportWidth,
  onViewportWidthChange,
  ...props
}: PageToolbarSharedProps & {
  viewportWidth: number;
  onViewportWidthChange: (width: number) => void;
}) => {
  const [tool, setTool] = useState<EditorTool | null>(null);
  return (
    <>
      <PageToolbarShell {...props} navigation='chat' onOpenEditorTool={setTool}>
        <div className='flex min-w-0 flex-1 items-center justify-center gap-2'>
          <ModeTools />
          <ViewportTools width={viewportWidth} onWidthChange={onViewportWidthChange} />
          <HistoryTools />
        </div>
      </PageToolbarShell>
      <EditorToolDialog tool={tool} onClose={() => setTool(null)} />
    </>
  );
};
