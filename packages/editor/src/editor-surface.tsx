import type { ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { EditorCanvas } from './components/editor-layout/editor-canvas';
import { useEditorContext } from './hooks/use-editor-context';
import { useEditorStore } from './session/editor-context';
import { getEditorDocument } from './session/editor-document';

export const EditorSurface = ({
  children,
  viewportWidth,
}: {
  children?: ReactNode;
  viewportWidth?: number;
}): React.JSX.Element => {
  const editor = useEditorContext();
  const { assembly } = getEditorDocument(editor);
  const { readOnly, readOnlyMessage } = useEditorStore(
    useShallow(({ readOnly, readOnlyMessage }) => ({ readOnly, readOnlyMessage })),
  );
  return (
    <div className='relative flex min-h-0 flex-1 flex-col'>
      <EditorCanvas groups={assembly!.groups} viewportWidth={viewportWidth} />
      {children}
      {readOnly && (
        <div
          className='absolute inset-0 z-20 grid place-items-center bg-white/45 backdrop-blur-[1px] dark:bg-zinc-950/55'
          role='status'
        >
          <span className='rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-600 shadow-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'>
            {readOnlyMessage ?? '当前不可编辑'}
          </span>
        </div>
      )}
    </div>
  );
};
