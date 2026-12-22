import { type FileSchemaPageRef } from './schema-contracts';
import { type PageRecord, type ProjectRecord } from '@origamix/shared';
import { notFound } from '../errors';

export const requireFileSchemaPage = (
  project: (Pick<ProjectRecord, 'id' | 'status'> & { path?: string }) | undefined,
  page: PageRecord | undefined,
): FileSchemaPageRef => {
  if (
    !project?.path ||
    project.status !== 0 ||
    !page ||
    page.status !== 0 ||
    page.projectId !== project.id
  )
    throw notFound('页面不存在');
  return {
    projectPath: project.path,
    pageId: page.id,
    slug: page.slug,
    relativePath: page.relativePath,
  };
};

export const fileSchemaPageResolver =
  (projects: {
    getProject?: (projectId: string) => ProjectRecord | undefined;
    getPage?: (projectId: string, pageId: string) => PageRecord | undefined;
  }) =>
  (projectId: string, pageId: string): FileSchemaPageRef =>
    requireFileSchemaPage(projects.getProject?.(projectId), projects.getPage?.(projectId, pageId));
