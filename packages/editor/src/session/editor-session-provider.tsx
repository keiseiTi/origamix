import { Toaster, createToastManager } from '@origamix/ui';
import { useLayoutEffect, useState, type ReactNode } from 'react';
import { EditorSessionContext, type EditorBinding } from './editor-context';

import { CanvasDragContext } from '../components/canvas/canvas-drag-context';

const EditorConnection = ({ connect }: { connect: () => () => void }) => {
  useLayoutEffect(connect, [connect]);
  return null;
};

export const EditorSessionProvider = ({
  session,
  children,
}: {
  session: EditorBinding;
  children: ReactNode;
}) => {
  const [notifications] = useState(createToastManager);
  return (
    <Toaster toastManager={notifications}>
      <EditorSessionContext.Provider value={session}>
        <EditorConnection connect={session.connect} />
        <CanvasDragContext notifications={notifications}>{children}</CanvasDragContext>
      </EditorSessionContext.Provider>
    </Toaster>
  );
};
