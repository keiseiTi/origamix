import { Toaster, createToastManager } from '@origamix/ui';
import { useLayoutEffect, useState, type ReactNode } from 'react';
import { EditorSessionContext } from './editor-context';
import type { createEditorStore } from './editor-store';
import { CanvasDragContext } from '../components/canvas/canvas-drag-context';

const EditorConnection = ({ connect }: { connect: () => () => void }) => {
  useLayoutEffect(connect, [connect]);
  return null;
};

export const EditorSessionProvider = ({
  store,
  connect,
  children,
}: {
  store: ReturnType<typeof createEditorStore>;
  connect: () => () => void;
  children: ReactNode;
}) => {
  const [notifications] = useState(createToastManager);
  return (
    <Toaster toastManager={notifications}>
      <EditorSessionContext.Provider value={store}>
        <EditorConnection connect={connect} />
        <CanvasDragContext notifications={notifications}>{children}</CanvasDragContext>
      </EditorSessionContext.Provider>
    </Toaster>
  );
};
