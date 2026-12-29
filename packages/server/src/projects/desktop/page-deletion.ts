import { join } from 'node:path';
import { resolveProjectStack, type ProjectRecord, type PageRecord } from '@origamix/shared';
import { conflict, invalid, notFound } from '../../errors';
import { discardInitializedPageSchema, requireFileSchemaPage } from '../../schema/schema-service';
import { pagesWithout } from '../shared/page-references';
import { manifestHash } from '../shared/project-settings';
import { resolvePageDirectory } from './page-directory';
import { type PageDeletion, readPageDeletion, writePageDeletion } from './page-deletion-store';
import type { ProjectManifestStore } from './project-manifest-store';
import type { ProjectRepository } from './project-repository';
import type { ProjectSourceService } from './project-source';

// Both preflight and execution read the current manifest under the project lock.
// A completed deletion needs no further filesystem or repository changes.
export const preparePageDeletion = async (
  {
    projects,
    store,
    files,
  }: { projects: ProjectRepository; store: ProjectManifestStore; files: ProjectSourceService },
  project: ProjectRecord,
  pageId: string,
  page: PageRecord | undefined,
  expectedHash?: string,
) => {
  const projectId = project.id;
  const source = await store.readSource(project.path);
  const manifest = await store.loadSource(project.path, source);
  const declared = manifest.pages.find((item) => item.pageId === pageId);
  if (expectedHash && declared && expectedHash !== manifestHash(source))
    throw conflict('项目配置已变化，请重新核对并确认删除');
  if (manifest.projectId !== projectId) throw invalid('项目清单归属不匹配');
  let deletion = await readPageDeletion(project.path, pageId);
  if (deletion && deletion.projectId !== projectId) throw invalid('页面删除记录归属不匹配');
  if (deletion?.state === 'completed') return null;
  if (page && projects.hasActiveRuns(projectId, pageId))
    throw conflict('页面 Agent 正在运行，请先停止后再删除');
  const resume = !!deletion;
  for (const item of manifest.pages)
    await resolvePageDirectory(project.path, manifest.pageDirectory, item.slug);
  await pagesWithout(
    manifest,
    pageId,
    ({ pageId: id, slug }) => {
      const ref = requireFileSchemaPage(project, projects.getPage(projectId, id));
      if (ref.relativePath !== join('src', manifest.pageDirectory, ref.slug) || slug !== ref.slug)
        throw conflict('页面路径已变化，请重新打开项目');
      return ref;
    },
    resume,
  );
  if (!deletion) {
    if (!page || !declared || declared.slug !== page.slug) throw notFound('页面不存在');
    deletion = {
      version: 1,
      projectId,
      pageId,
      pageDirectory: manifest.pageDirectory,
      slug: page.slug,
      state: 'pending',
    };
  }
  if (
    declared &&
    (declared.slug !== deletion.slug || manifest.pageDirectory !== deletion.pageDirectory)
  )
    throw conflict('待删除页面路径已变化，请恢复原页面清单后重试');
  const deletedSlug = deletion.slug;
  if (
    deletion.state === 'pending' &&
    manifest.pages.some((item) => item.pageId !== pageId && item.slug === deletedSlug) &&
    manifest.pageDirectory === deletion.pageDirectory
  )
    throw conflict('待删除目录已被其他页面使用');
  if (deletion.state === 'pending') {
    await files.checkPageDirectory(
      project.path,
      deletion.pageDirectory,
      deletion.slug,
      resolveProjectStack(manifest),
      manifest.runtime,
      resume,
      pageId,
    );
  }
  return { deletion, declared: Boolean(declared) };
};

export const archivePageForDeletion = async (
  files: ProjectSourceService,
  projectPath: string,
  deletion: PageDeletion,
): Promise<PageDeletion> => {
  const { pageId } = deletion;
  await writePageDeletion(projectPath, deletion);
  // Keep the durable intent across every destructive stage. Only an explicit retry resumes it.
  await files.removePageDirectory(projectPath, deletion.pageDirectory, deletion.slug, pageId);
  await discardInitializedPageSchema({
    projectPath,
    pageId,
    slug: deletion.slug,
    relativePath: join('src', deletion.pageDirectory, deletion.slug),
  });
  deletion = { ...deletion, state: 'files_removed' };
  await writePageDeletion(projectPath, deletion);
  return deletion;
};
