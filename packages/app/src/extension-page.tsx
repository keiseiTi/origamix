import { useWorkbench } from '@/store/workbench';
import { useEffect } from 'react';
import { useBlocker, useLocation, useNavigate } from 'react-router';
import { Dialog, DialogContent, DialogTitle } from '@origamix/ui';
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
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) void navigate('/', { replace: true });
      }}
    >
      <DialogContent className='flex h-dvh w-screen max-w-none flex-col rounded-none sm:max-w-none'>
        <DialogTitle>{page.label}</DialogTitle>
        <div className='min-h-0 flex-1 overflow-auto'>
          <page.component key={instanceId} />
        </div>
      </DialogContent>
    </Dialog>
  );
};
