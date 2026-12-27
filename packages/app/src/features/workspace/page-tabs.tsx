import { useWorkspaceNavigation } from '@/store/workspace-navigation';
import type { Workbench } from '@/store/workbench';
import { projectKey, pageKey } from '@/services/workspaces';
import { useErrorToast } from '@/hooks/use-error-toast';
import { useWorkbench } from '@/store/workbench';
import { Button } from '@origamix/ui';
import { X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePreferencesStore } from '@/store/preferences';

import { isMacDesktop } from '@/lib/workbench-host';

const macDesktop = isMacDesktop();
interface PageTabsProps {
  onSelect: (pageId: string) => void;
  onClose: (pageId: string) => void;
}

export const PageTabs = ({ onSelect, onClose }: PageTabsProps): React.JSX.Element => {
  const navigation = useWorkspaceNavigation();
  const { useWorkbenchStore } = useWorkbench();
  const empty = useWorkbenchStore((state) => !state.openPages.length);
  const sidebarCollapsed = usePreferencesStore((state) => state.sidebarCollapsed);

  if (empty && navigation?.entries.length === 1)
    return (
      <div
        aria-hidden='true'
        className='flex h-10 shrink-0 border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900'
      >
        {sidebarCollapsed && macDesktop && <span className='window-no-drag-region w-32 shrink-0' />}
        <span className='window-drag-region min-w-0 flex-1' />
      </div>
    );

  return (
    <nav
      aria-label='已打开页面'
      className='window-drag-region flex h-10 shrink-0 items-stretch overflow-x-auto bg-zinc-50 dark:bg-zinc-900'
    >
      {sidebarCollapsed && macDesktop && (
        <span
          aria-hidden='true'
          className='window-no-drag-region w-32 shrink-0 border-r border-b border-zinc-200 dark:border-zinc-800'
        />
      )}
      {sidebarCollapsed && !macDesktop && (
        <span
          aria-hidden='true'
          className='window-no-drag-region w-12 shrink-0 border-b border-zinc-200 dark:border-zinc-800'
        />
      )}
      {navigation?.entries.map(({ workbench }) => (
        <TabGroup
          key={workbench.instanceId}
          workbench={workbench}
          onSelect={onSelect}
          onClose={onClose}
        />
      ))}
      <span
        aria-hidden='true'
        className='window-drag-region min-w-0 flex-1 border-b border-zinc-200 dark:border-zinc-800'
      />
    </nav>
  );
};

const TabGroup = ({ workbench, onSelect, onClose }: PageTabsProps & { workbench: Workbench }) => {
  const navigation = useWorkspaceNavigation();
  const multiple = (navigation?.entries.length ?? 1) > 1;
  const selected = navigation?.active.workbench === workbench;
  const sidebarCollapsed = usePreferencesStore((state) => state.sidebarCollapsed);
  const { useWorkspaceStore, useWorkbenchStore, workspace } = workbench;
  const projects = useWorkspaceStore((state) => state.projects);
  const { openPages, activeTabId } = useWorkbenchStore(
    useShallow((state) => ({
      openPages: state.openPages,
      activeTabId: state.activeTabId,
    })),
  );

  const ready = useWorkspaceStore((state) => state.initialization.status === 'ready');
  const error = useWorkbenchStore((state) => state.transitionError);
  useErrorToast(selected ? null : error);
  if (!ready) return null;
  return (
    <>
      {openPages.map((page, index) => {
        const active = selected && page.id === activeTabId;
        const ref = { ...workspace, projectId: page.projectId, pageId: page.id };
        const label = multiple ? workspace.name + ' · ' + page.name : page.name;
        const manifestMissing = projects.find(
          (project) => project.id === page.projectId,
        )?.manifestMissing;
        return (
          <div
            key={page.type === 'project' ? projectKey(ref) : pageKey(ref)}
            className={`window-no-drag-region group flex min-w-32 max-w-56 items-center border-r border-zinc-200 px-1 dark:border-zinc-800 ${
              sidebarCollapsed && !macDesktop && index === 0 ? 'border-l' : ''
            } ${
              active
                ? 'bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100'
                : 'border-b border-zinc-200 text-zinc-500 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800'
            }`}
          >
            <button
              type='button'
              className={`h-full min-w-0 flex-1 truncate px-2 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary${manifestMissing ? ' text-red-700 dark:text-red-400' : ''}`}
              aria-current={active ? 'page' : undefined}
              title={label}
              onClick={() =>
                selected ? onSelect(page.id) : void navigation?.select(workspace, page)
              }
            >
              {label}
            </button>
            <Button
              size='icon-sm'
              variant='ghost'
              className='h-6 min-h-6 w-6 min-w-6 opacity-0 group-hover:opacity-100 focus:opacity-100'
              aria-label={`关闭 ${label}`}
              onClick={() =>
                selected
                  ? onClose(page.id)
                  : void workbench.runWorkspaceTransition(
                      page.id,
                      () => useWorkbenchStore.getState().closePage(page.id),
                      true,
                    )
              }
            >
              <X size={14} />
            </Button>
          </div>
        );
      })}
    </>
  );
};
