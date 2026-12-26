import type { BackendServices } from './backend';
import { workbenchHost } from '@/lib/workbench-host';

export interface WorkspaceRef {
  readonly kind: 'local' | 'self-hosted' | 'cloud';
  readonly workspaceId: string;
}
export interface ProjectRef extends WorkspaceRef {
  readonly projectId: string;
}
export interface PageRef extends ProjectRef {
  readonly pageId: string;
}
export const workspaceKey = (ref: WorkspaceRef) => JSON.stringify([ref.kind, ref.workspaceId]);
export const projectKey = (ref: ProjectRef) =>
  JSON.stringify([ref.kind, ref.workspaceId, ref.projectId]);
export const pageKey = (ref: PageRef) =>
  JSON.stringify([ref.kind, ref.workspaceId, ref.projectId, ref.pageId]);
export interface Workspace extends WorkspaceRef {
  readonly name: string;
}
export interface WorkspaceService {
  list: () => readonly Workspace[];
  backendFor: (workspace: WorkspaceRef) => BackendServices;
  initial?: WorkspaceRef;
}
export const defaultWorkspace = (): Workspace =>
  typeof window !== 'undefined' && workbenchHost() === 'desktop'
    ? { kind: 'local', workspaceId: 'local', name: '本地空间' }
    : { kind: 'self-hosted', workspaceId: 'default', name: '自部署空间' };

export const projectCapabilities = (workspace: WorkspaceRef) => {
  const local = workspace.kind === 'local';
  const directories = local && typeof window !== 'undefined' ? window.api?.dialog : undefined;
  return {
    directories,
    creation: local ? ('directory' as const) : ('managed' as const),
    canCreate: !local || Boolean(directories?.chooseProjectParent),
    canOpen: Boolean(directories?.chooseExistingProject),
    delivery: local ? ('apply' as const) : ('zip' as const),
    deletion: local ? ('detach' as const) : ('delete' as const),
  };
};
