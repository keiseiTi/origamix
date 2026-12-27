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
): Promise<PagePreviewSnapshot> => {
  const [working, stack] = await Promise.all([
    backend.schemaService.workingState(projectId, pageId),
    backend.projectsService.stack(projectId),
  ]);
  const installedMaterials = working.schema.imports?.length
    ? resolvePageMaterials(working.schema, await backend.materialCenter.installed(projectId))
    : undefined;
  const snapshot = {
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
