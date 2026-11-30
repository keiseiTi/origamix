import { createHash } from 'node:crypto';
import {
  equalJson,
  isProjectLayoutEnabled,
  projectShellIssue,
  type ProjectManifest,
  type ProjectNavigationInfo,
  type ProjectRouting,
  type ProjectSettings,
  type ProjectSettingsUpdate,
} from '@origamix/shared';
import { conflict, invalid } from '../errors';

export const requireProjectName = (name: string): string => {
  if (!name || /[\\/:*?"<>|]/.test(name)) throw invalid('项目名称无效');
  return name;
};

export const manifestHash = (source: string): string =>
  createHash('sha256').update(source).digest('hex');

export const projectSettings = (
  manifest: ProjectManifest,
  manifestHash: string,
): ProjectSettings => ({
  projectId: manifest.projectId,
  name: manifest.name,
  pages: manifest.pages,
  shell: manifest.shell,
  layout: manifest.layout,
  routing: manifest.routing,
  manifestHash,
});

export const projectNavigation = (manifest: ProjectManifest): ProjectNavigationInfo => ({
  runtime: manifest.runtime,
  layoutEnabled: isProjectLayoutEnabled(manifest),
  loginPageId: manifest.shell.loginPageId,
  pages: manifest.pages.map(({ pageId, name }) => ({ pageId, name })),
});

const sameProjectRouting = (left: ProjectRouting, right: ProjectRouting): boolean =>
  left.mode === right.mode && left.basePath === right.basePath;

export const prepareProjectSettings = (manifest: ProjectManifest, input: ProjectSettingsUpdate) => {
  const name = requireProjectName(input.name?.trim() ?? manifest.name);
  const shell = input.shell ?? manifest.shell;
  const layout = { ...manifest.layout, ...input.layout };
  const routing = input.routing ?? manifest.routing;
  const issue = projectShellIssue(shell, manifest.pages);
  if (issue) throw invalid(issue);
  const changed =
    manifest.name !== name ||
    !equalJson(manifest.shell, shell) ||
    !equalJson(manifest.layout, layout) ||
    !sameProjectRouting(manifest.routing, routing);
  return {
    changed,
    manifest: {
      ...manifest,
      name,
      shell,
      layout,
      routing,
    },
  };
};

export const pagesWithout = (
  manifest: ProjectManifest,
  pageId: string,
  conflictMessage: string,
) => {
  const pages = manifest.pages.filter((page) => page.pageId !== pageId);
  if (projectShellIssue(manifest.shell, pages)) throw conflict(conflictMessage);
  return pages;
};

export const duplicatePageName = (name: string): string =>
  `${Array.from(name).slice(0, 77).join('')} 副本`;
