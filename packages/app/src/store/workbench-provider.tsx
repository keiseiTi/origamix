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
  const [entries, setEntries] = useState(() => createWorkbenchEntries(services));
  const [selected, setSelected] = useState(
    () => initialEntry(entries, services.workspaces?.initial).workbench.key,
  );
  const active = entries.find((entry) => entry.workbench.key === selected) ?? entries[0];
  useEffect(() => {
    const source = services.workspaces;
    if (!source?.subscribe) return;
    const update = () => setEntries((previous) => createWorkbenchEntries(services, previous));
    const unsubscribe = source.subscribe(update);
    update();
    return unsubscribe;
  }, [services]);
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
        setSelected(target.workbench.key);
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
        <WorkspaceScope key={entry.workbench.instanceId} entry={entry}>
          <InitializeWorkspace entry={entry} />
        </WorkspaceScope>
      ))}
      <WorkspaceScope entry={active}>{children}</WorkspaceScope>
    </NavigationContext.Provider>
  );
};
