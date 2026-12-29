import {
  isProjectManifest,
  type ProjectManifest,
  type ProjectRecord,
  type PageRecord,
} from '@origamix/shared';
import { materialLock } from '../../materials/install';
import { invalid, notFound } from '../../errors';
import { hashJson } from '../../infrastructure/json-hash';
import type { ProjectRow, PageRow } from './web-project-repository';
export interface WebProject {
  row: ProjectRow;
  manifest: ProjectManifest;
  pages: PageRow[];
}

// Page order and identity come from rows. Material locks are checked before exposing the manifest.
export const configuration = ({
  runtime,
  framework,
  materialSet,
  pageDirectory,
  installedMaterials,
  name,
  shell,
  layout,
  routing,
  application,
}: ProjectManifest) => ({
  runtime,
  framework,
  materialSet,
  pageDirectory,
  ...(installedMaterials
    ? { installedMaterials, materialLocks: installedMaterials.map(materialLock) }
    : {}),
  name,
  shell,
  layout,
  routing,
  ...(application ? { application } : {}),
});

export const toProject = (
  row: ProjectRow,
  manifest: ProjectManifest,
): Omit<ProjectRecord, 'path'> => ({
  id: row.id,
  name: manifest.name,
  status: 0,
  createdAt: row.created_at,
  lastOpenedAt: row.created_at,
});

export const toPage = (row: PageRow, manifest: ProjectManifest): PageRecord => ({
  id: row.id,
  projectId: row.project_id,
  slug: row.slug,
  name: row.name,
  relativePath: `src/${manifest.pageDirectory}/${row.slug}`,
  status: 0,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export const buildProject = (row: ProjectRow, pages: PageRow[]): WebProject => {
  if (!row.configuration || typeof row.configuration !== 'object')
    throw invalid('Web 项目配置无效');
  const { materialLocks, ...stored } = row.configuration as typeof row.configuration & {
    materialLocks?: unknown;
  };
  const manifest: unknown = {
    ...stored,
    projectId: row.id,
    code: row.code,
    pages: pages.map((page) => ({ pageId: page.id, name: page.name, slug: page.slug })),
  };
  if (!isProjectManifest(manifest)) throw invalid('Web 项目配置无效');
  if (
    hashJson(materialLocks ?? null) !==
    hashJson(manifest.installedMaterials?.map(materialLock) ?? null)
  )
    throw invalid('Web 项目物料摘要不一致');
  return { row, manifest, pages };
};

export const findPage = (project: WebProject, pageId: string) => {
  const page = project.pages.find(({ id }) => id === pageId);
  if (!page) throw notFound('页面不存在');
  return page;
};
