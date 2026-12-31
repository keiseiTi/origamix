import { compileInstallation } from '@origamix/api-core';
import type { WorkspaceRef } from '@/services/workspaces';
import type { BackendServices } from '@/services/backend';
import { nanoid } from 'nanoid';
import {
  defaultApplicationConfig,
  resolvePageMaterials,
  isPagePreviewSnapshot,
  type PagePreviewSnapshot,
} from '@origamix/shared';

export const loadPagePreviewSnapshot = async (
  backend: BackendServices,
  projectId: string,
  pageId: string,
  theme: 'light' | 'dark',
  _workspace: WorkspaceRef,
  applicationPreview = false,
): Promise<PagePreviewSnapshot> => {
  const [working, stack] = await Promise.all([
    backend.schemaService.workingState(projectId, pageId),
    backend.projectsService.stack(projectId),
  ]);
  const installedMaterials = working.schema.imports?.length
    ? resolvePageMaterials(working.schema, await backend.materialCenter.installed(projectId))
    : undefined;
  const requests = Object.values(working.schema.flows).flatMap((flow) =>
    Object.values(flow.nodes).filter((node) => node.type === 'interfaceRequest'),
  );
  const usesApi = requests.some((node) => node.props.apiId);
  const installed =
    applicationPreview || usesApi ? await backend.apiLibrary.installed(projectId) : null;
  if (usesApi && !installed) throw new Error('请先在项目接口中关联并重新绑定接口');
  const api = installed ? (await compileInstallation(installed)).manifest : undefined;
  const settings =
    requests.length && !applicationPreview
      ? await backend.projectsService.settings(projectId)
      : undefined;
  const snapshot = {
    ...(api ? { api, environmentId: 'preview' } : {}),
    ...(settings ? { application: settings.application ?? defaultApplicationConfig() } : {}),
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
