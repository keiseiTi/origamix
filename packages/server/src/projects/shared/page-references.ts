import { inspectPageForDeletion } from '../../schema/schema-service';
import type { SchemaPageRef } from '../../schema/schema-contracts';
import { projectShellIssue, type ProjectManifest } from '@origamix/shared';
import { conflict } from '../../errors';
export const pagesWithout = async (
  manifest: ProjectManifest,
  pageId: string,
  resolve: (page: ProjectManifest['pages'][number]) => SchemaPageRef,
  resume = false,
) => {
  const pages = manifest.pages.filter((page) => page.pageId !== pageId);
  if (projectShellIssue(manifest.shell, pages))
    throw conflict('页面仍被项目设置引用，请先移除菜单、首页、404、登录页或独立页面配置中的关联');
  for (const page of manifest.pages) {
    if (resume && page.pageId === pageId) continue;
    const location = await inspectPageForDeletion(resolve(page), pageId);
    if (location)
      throw conflict(`页面“${page.name}”${location}引用了该页面，请先解除跳转并保存或应用`);
  }
  return pages;
};
