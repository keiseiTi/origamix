import { projectKey, type WorkspaceRef } from '@/services/workspaces';
import type { BackendServices } from '@/services/backend';
import { nanoid } from 'nanoid';
import {
  resolvePageMaterials,
  isPagePreviewSnapshot,
  type PagePreviewSnapshot,
} from '@origamix/shared';

export const loadPagePreviewSnapshot = async (
  backend: BackendServices,
  projectId: string,
  pageId: string,
  theme: 'light' | 'dark',
  workspace: WorkspaceRef,
  applicationPreview = false,
): Promise<PagePreviewSnapshot> => {
  const [working, stack] = await Promise.all([
    backend.schemaService.workingState(projectId, pageId),
    backend.projectsService.stack(projectId),
  ]);
  const installedMaterials = working.schema.imports?.length
    ? resolvePageMaterials(working.schema, await backend.materialCenter.installed(projectId))
    : undefined;
  const usesApi = Object.values(working.schema.flows).some((flow) =>
    Object.values(flow.nodes).some((node) => node.type === 'interfaceRequest' && node.props.apiId),
  );
  const catalog =
    applicationPreview || usesApi
      ? await backend.projectsService.apiCatalog.load(projectId)
      : undefined;
  const key = catalog && projectKey({ ...workspace, projectId }) + ':' + catalog.preferenceKey;
  const selected = key ? localStorage.getItem(key) : null;
  const environmentId = catalog?.document.environments.find(
    (env) => env.environmentId === selected,
  )?.environmentId;
  const settings =
    usesApi && !applicationPreview ? await backend.projectsService.settings(projectId) : undefined;
  const snapshot = {
    ...(catalog?.document.revision
      ? { api: catalog.document, environmentId, application: settings?.application }
      : {}),
    ...(installedMaterials ? { installedMaterials } : {}),
    snapshotId: nanoid(),
    pageId,
    stack,
    theme,
    schema: working.schema,
    hash: working.workingHash,
    workingVersion: working.workingVersion,
    revisionId: working.revisionId,
  };
  if (!isPagePreviewSnapshot(snapshot)) throw new Error('页面预览数据无效，请重试');
  return snapshot;
};
