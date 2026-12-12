import { requireProjectName } from './project-validation';
import { createHash } from 'node:crypto';
import {
  PROJECT_SETTINGS_AGENT_ACTIVE,
  equalJson,
  isProjectLayoutEnabled,
  projectShellIssue,
  type ProjectManifest,
  type ProjectNavigationInfo,
  type ProjectRouting,
  type ProjectSettings,
  type ProjectSettingsUpdate,
} from '@origamix/shared';
import { ApiError, invalid } from '../../errors';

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

const prepareProjectSettings = (manifest: ProjectManifest, input: ProjectSettingsUpdate) => {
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

export const prepareSettingsUpdate = async (
  manifest: ProjectManifest,
  input: ProjectSettingsUpdate,
  hasActiveRuns: () => boolean | Promise<boolean>,
) => {
  const next = prepareProjectSettings(manifest, input);
  if (next.changed && (await hasActiveRuns()))
    throw new ApiError(
      '项目 Agent 正在运行，请停止后再保存项目设置',
      409,
      PROJECT_SETTINGS_AGENT_ACTIVE,
    );
  return next;
};
