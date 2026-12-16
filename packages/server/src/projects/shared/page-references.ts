import { inspectPageReferences } from '../../schema/schema-service';
import type { SchemaPageRef } from '../../schema/schema-contracts';
import { projectShellIssue, type ProjectManifest } from '@origamix/shared';
import { conflict, invalid } from '../../errors';
export const pagesWithout = async (
  manifest: ProjectManifest,
  pageId: string,
  resolve: (page: ProjectManifest['pages'][number]) => SchemaPageRef,
  resume = false,
) => {
  const pages = manifest.pages.filter((page) => page.pageId !== pageId);
  if (manifest.application?.auth.publicPageIds.includes(pageId))
    throw conflict('请先移除公开页面配置');
  if (projectShellIssue(manifest.shell, pages))
    throw conflict('页面仍被项目设置引用，请先移除菜单、首页、404、登录页或独立页面配置中的关联');
  for (const page of manifest.pages) {
    if (resume && page.pageId === pageId) continue;
    const location = await inspectPageReferences(resolve(page), { pageId });
    if (location)
      throw conflict(`页面“${page.name}”${location}引用了该页面，请先解除跳转并保存或应用`);
  }
  return pages;
};

export const checkVariableChanges = async (
  before: ProjectManifest,
  after: ProjectManifest,
  resolve: (page: ProjectManifest['pages'][number]) => SchemaPageRef | Promise<SchemaPageRef>,
) => {
  const next = new Map(after.application?.variables.map((v) => [v.name, v.type]));
  const variables = new Set(
    before.application?.variables.filter((v) => next.get(v.name) !== v.type).map((v) => v.name),
  );
  if (!variables.size) return;
  for (const page of before.pages) {
    const where = await inspectPageReferences(await resolve(page), { variables });
    if (where)
      throw invalid(
        '页面“' + page.name + '”' + where + ' 仍引用应用变量，请先解除引用再删除、重命名或修改类型',
      );
  }
};
