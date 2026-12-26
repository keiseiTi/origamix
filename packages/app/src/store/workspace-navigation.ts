import { createContext, useContext } from 'react';
import type { AppServices } from '@/services/backend';
import { defaultWorkspace, workspaceKey, type WorkspaceRef } from '@/services/workspaces';
import { createWorkbench, type Workbench, useWorkbench } from './workbench';
export type WorkspaceEntry = { workbench: Workbench; services: AppServices };
export const activeKey = 'origamix:active-workspace';

export const createWorkbenchEntries = (
  services: AppServices,
  previous: readonly WorkspaceEntry[] = [],
) => {
  const source = services.workspaces;
  const spaces = source ? source.list() : [defaultWorkspace()];
  if (!spaces.length || spaces.filter((w) => w.kind === 'local').length > 1)
    throw new Error('需要至少一个空间，且只能有一个本地空间');
  const keys = new Set<string>();
  return spaces.map((space) => {
    if (!['local', 'cloud', 'self-hosted'].includes(space.kind))
      throw new Error('不支持的空间类型');
    const key = workspaceKey(space);
    if (!space.workspaceId.trim() || !space.name.trim() || keys.has(key))
      throw new Error('空间名称或标识无效，或空间标识重复');
    keys.add(key);
    const backend = source ? source.backendFor(space) : services.backend;
    if (!backend) throw new Error('空间未绑定后端服务');
    const retained = previous.find(
      (entry) => entry.workbench.workspace === space && entry.services.backend === backend,
    );
    if (retained) return retained;
    return {
      workbench: createWorkbench(space),
      services: source ? { ...services, backend } : services,
    };
  });
};

type Navigation = {
  entries: readonly WorkspaceEntry[];
  active: WorkspaceEntry;
  select: (workspace: WorkspaceRef, tab?: { id: string; projectId: string }) => Promise<void>;
};
export const NavigationContext = createContext<Navigation | null>(null);
export const useWorkspaceNavigation = () => useContext(NavigationContext);

export const useWorkspace = () => useWorkbench().workspace;
