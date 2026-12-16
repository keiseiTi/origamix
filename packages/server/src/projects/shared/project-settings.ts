import { referencesVariable } from '../../schema/variable-references';
import { requireProjectName } from './project-validation';
import { createHash } from 'node:crypto';
import {
  applicationIssue,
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
  ...(manifest.application ? { application: manifest.application } : {}),
  layout: manifest.layout,
  routing: manifest.routing,
  manifestHash,
});

export const variableMetadata = (manifest: ProjectManifest) =>
  manifest.application
    ? {
        appVariables: manifest.application.variables.map(({ name, type, description }) => ({
          name,
          type,
          description,
        })),
      }
    : {};
export const projectNavigation = (manifest: ProjectManifest): ProjectNavigationInfo => ({
  runtime: manifest.runtime,
  layoutEnabled: isProjectLayoutEnabled(manifest),
  ...variableMetadata(manifest),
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
  const application = input.application ?? manifest.application;
  const issue =
    projectShellIssue(shell, manifest.pages) ??
    (application && applicationIssue(application, manifest.pages, shell));
  if (issue) throw invalid(issue);
  if (application?.onInit && manifest.application) {
    const names = new Set(application.variables.map((item) => item.name));
    const removed = new Set(
      manifest.application.variables.map((item) => item.name).filter((name) => !names.has(name)),
    );
    if (removed.size && referencesVariable(application.onInit.flow, removed))
      throw invalid('应用初始化仍引用应用变量，请先修改流程');
  }
  const changed =
    manifest.name !== name ||
    (application !== undefined && !equalJson(manifest.application, application)) ||
    !equalJson(manifest.shell, shell) ||
    !equalJson(manifest.layout, layout) ||
    !sameProjectRouting(manifest.routing, routing);
  return {
    changed,
    manifest: {
      ...manifest,
      ...(application ? { application } : {}),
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
