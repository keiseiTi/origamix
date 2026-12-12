import { Redo2, Undo2 } from 'lucide-react';
import { ToolbarIconButton } from './toolbar-icon-button';
import { useEditorContext, useEditorSelector } from '@origamix/editor';

export const HistoryTools = () => {
  const editor = useEditorContext();
  const canUndo = useEditorSelector((state) => state.canUndo && !state.readOnly);
  const canRedo = useEditorSelector((state) => state.canRedo && !state.readOnly);
  const mode = useEditorSelector((state) => state.mode);
  if (mode !== 'view') return null;
  return (
    <div className='flex overflow-hidden rounded-lg border border-border'>
      <ToolbarIconButton
        className='rounded-none border-r border-border'
        label='撤销'
        disabled={!canUndo}
        onClick={editor.undo}
      >
        <Undo2 />
      </ToolbarIconButton>
      <ToolbarIconButton
        className='rounded-none'
        label='重做'
        disabled={!canRedo}
        onClick={editor.redo}
      >
        <Redo2 />
      </ToolbarIconButton>
    </div>
  );
};
