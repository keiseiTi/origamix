import { useEffect, useState, useCallback, type ReactNode } from 'react';
import { AppServicesContext } from '@/services/context';
import type { AppServices } from '@/services/backend';
import { workspaceKey, type WorkspaceRef } from '@/services/workspaces';
import { WorkbenchContext } from './workbench';
import { useWorkspaceInitialization } from '@/features/workspace/hooks/use-workspace-initialization';
import {
  activeKey,
  createWorkbenchEntries,
  NavigationContext,
  type WorkspaceEntry,
} from './workspace-navigation';

export const WorkspaceScope = ({
  entry,
  children,
}: {
  entry: WorkspaceEntry;
  children: ReactNode;
}) => (
  <WorkbenchContext.Provider value={entry.workbench}>
    <AppServicesContext.Provider value={entry.services}>{children}</AppServicesContext.Provider>
  </WorkbenchContext.Provider>
);

const InitializeWorkspace = ({ entry }: { entry: WorkspaceEntry }) => {
  const { watchBackendConnection } = entry.services.backend.client;
  useEffect(() => watchBackendConnection(), [watchBackendConnection]);
  useWorkspaceInitialization();
  return null;
};

const initialEntry = (entries: WorkspaceEntry[], initial?: WorkspaceRef) => {
  let key = initial ? workspaceKey(initial) : null;
  try {
    key ??= sessionStorage.getItem(activeKey);
  } catch {
    /* storage is optional */
  }
  return entries.find((entry) => entry.workbench.key === key) ?? entries[0];
};

export const WorkbenchProvider = ({
  services,
  children,
}: {
  services: AppServices;
  children: ReactNode;
}) => {
  const [entries] = useState(() => createWorkbenchEntries(services));
  const [active, setActive] = useState(() => initialEntry(entries, services.workspaces?.initial));
  const select = useCallback(
    async (ref: WorkspaceRef, tab?: { id: string; projectId: string }) => {
      const target = entries.find((entry) => entry.workbench.key === workspaceKey(ref));
      if (!target) throw new Error('空间不可用');
      if (active === target && !tab) return;
      await active.workbench.runWorkspaceTransition('', () => {
        const state = target.workbench.useWorkbenchStore.getState();
        if (tab) {
          if (
            !state.openPages.some(
              (item) => item.id === tab.id && item.projectId === tab.projectId,
            ) ||
            target.workbench.useWorkspaceStore.getState().initialization.status !== 'ready'
          )
            return;
          state.selectPage(tab.id);
        }
        setActive(target);
        try {
          sessionStorage.setItem(activeKey, target.workbench.key);
        } catch {
          /* keep the in-memory selection */
        }
      });
    },
    [active, entries],
  );
  return (
    <NavigationContext.Provider value={{ active, entries, select }}>
      {entries.map((entry) => (
        <WorkspaceScope key={entry.workbench.key} entry={entry}>
          <InitializeWorkspace entry={entry} />
        </WorkspaceScope>
      ))}
      <WorkspaceScope entry={active}>{children}</WorkspaceScope>
    </NavigationContext.Provider>
  );
};
