import { useWorkbench } from '@/store/workbench';
import { useEffect } from 'react';
import { useBlocker, useLocation, useNavigate } from 'react-router';
import { Dialog, DialogContent } from '@origamix/ui';
import { WorkbenchPageHeader } from '@/components/workbench/workbench-page-header';
import type { AppExtensions } from './extensions';

type Pages = NonNullable<AppExtensions['routes']>;

// A single route keeps the workbench, including unsaved tab-local state, mounted on Back/Forward.
export const ExtensionPage = ({ pages }: { pages: Pages }) => {
  const { runWorkspaceTransition, instanceId } = useWorkbench();
  const location = useLocation();
  const navigate = useNavigate();
  const page = pages.find((item) => item.path === location.pathname);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      currentLocation.pathname !== nextLocation.pathname &&
      pages.some((item) => item.path === nextLocation.pathname),
  );
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    let current = true;
    // Defer until after StrictMode's effect replay. A busy or failed transition never proceeds.
    queueMicrotask(async () => {
      if (!current) return;
      let allowed = false;
      await runWorkspaceTransition('', () => {
        allowed = true;
      });
      if (!current) return;
      if (allowed) blocker.proceed();
      else blocker.reset();
    });
    return () => {
      current = false;
    };
  }, [blocker, runWorkspaceTransition]);

  if (!page) return null;
  const close = () => void navigate('/', { replace: true });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className='window-no-drag-region flex h-dvh w-screen max-w-none flex-col gap-0 rounded-none p-0 sm:max-w-none'
      >
        <WorkbenchPageHeader title={page.label} onClose={close} draggable />
        <div className='min-h-0 flex-1 overflow-auto'>
          <page.component key={instanceId} />
        </div>
      </DialogContent>
    </Dialog>
  );
};
