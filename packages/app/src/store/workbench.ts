import { nanoid } from 'nanoid';
import { createContext, useContext } from 'react';
import { create } from 'zustand';
import { createWorkspaceStores } from './workspace';
import { createPendingOperations } from './pending-operations';
import { createTaskSignals } from '@/hooks/project-page-task';
import {
  defaultWorkspace,
  workspaceKey,
  projectCapabilities,
  type Workspace,
} from '@/services/workspaces';

export const createWorkbench = (workspace: Workspace) => {
  const key = workspaceKey(workspace);
  return {
    workspace,
    key,
    instanceId: nanoid(),
    capabilities: projectCapabilities(workspace),
    ...createWorkspaceStores(key),
    ...createTaskSignals(),
    usePendingOperations: createPendingOperations(),
    useModelStatus: create<{
      hasModelApiKey: boolean | undefined;
      setHasModelApiKey: (configured: boolean | undefined) => void;
    }>((set) => ({
      hasModelApiKey: undefined,
      setHasModelApiKey: (hasModelApiKey) => set({ hasModelApiKey }),
    })),
  };
};
export type Workbench = ReturnType<typeof createWorkbench>;
export const defaultWorkbench = createWorkbench(defaultWorkspace());
export const WorkbenchContext = createContext(defaultWorkbench);
export const useWorkbench = () => useContext(WorkbenchContext);
