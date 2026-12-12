import {
  DEFAULT_PROJECT_ROUTING,
  defaultProjectShell,
  BUILTIN_PROJECT_STACK,
  type ProjectManifest,
} from '@origamix/shared';

export type ProjectManifestInput = Pick<ProjectManifest, 'projectId' | 'name' | 'pageDirectory'> & {
  code: string;
  runtime?: ProjectManifest['runtime'];
  layout?: ProjectManifest['layout'];
  routing?: ProjectManifest['routing'];
};

export const createProjectManifest = (input: ProjectManifestInput): ProjectManifest => ({
  ...input,
  runtime: input.runtime ?? 'external',
  framework: BUILTIN_PROJECT_STACK.framework,
  materialSet: { ...BUILTIN_PROJECT_STACK.materialSet },
  pages: [],
  shell: defaultProjectShell(),
  layout: input.layout ?? { enabled: false, initialVariant: 'side' },
  routing: input.routing ?? { ...DEFAULT_PROJECT_ROUTING },
});
