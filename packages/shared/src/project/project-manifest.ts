import { MaterialPackageSchema, isMaterialPackage } from '../material/package.ts';
import { ApplicationConfigSchema, applicationIssue } from './application.ts';
import { ProjectShellSchema, projectShellIssue } from './project-shell.ts';

import { ProjectRoutingSchema, InitialLayoutVariantSchema } from './project-routing.ts';
import { Type } from '@sinclair/typebox';
import type { Static } from '@sinclair/typebox';
import { VersionedStackReferenceSchema } from './project-stack.ts';
import { Value } from '@sinclair/typebox/value';

export const TEMPLATE_PROJECT_ID = 'project_template';

export const ProjectPageManifestSchema = Type.Object({
  pageId: Type.String({ pattern: '^page_[A-Za-z0-9_-]+$' }),
  name: Type.String({ minLength: 1, maxLength: 80 }),
  slug: Type.String({ pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' }),
});

export const ProjectLayoutConfigSchema = Type.Object(
  { enabled: Type.Boolean(), initialVariant: InitialLayoutVariantSchema },
  { additionalProperties: false },
);

export const ProjectManifestSchema = Type.Object(
  {
    installedMaterials: Type.Optional(Type.Array(MaterialPackageSchema, { maxItems: 100 })),
    shell: ProjectShellSchema,
    application: Type.Optional(ApplicationConfigSchema),
    runtime: Type.Union([Type.Literal('origamix'), Type.Literal('external')]),
    code: Type.Optional(Type.String({ pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' })),
    projectId: Type.String({ pattern: '^project_[A-Za-z0-9_-]+$' }),
    name: Type.String({ minLength: 1, maxLength: 80 }),
    framework: Type.String({ minLength: 1, maxLength: 100 }),
    materialSet: VersionedStackReferenceSchema,
    pageDirectory: Type.String({ pattern: '^[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_-]+)*$' }),
    pages: Type.Array(ProjectPageManifestSchema),
    layout: ProjectLayoutConfigSchema,
    routing: ProjectRoutingSchema,
  },
  { additionalProperties: false },
);

export type ProjectPageManifest = Static<typeof ProjectPageManifestSchema>;

export type ProjectManifest = Static<typeof ProjectManifestSchema>;

export const isProjectManifest = (value: unknown): value is ProjectManifest => {
  if (!Value.Check(ProjectManifestSchema, value)) return false;
  const installed = value.installedMaterials ?? [];
  if (
    !installed.every(isMaterialPackage) ||
    new Set(installed.map((m) => m.name + '@' + m.version)).size !== installed.length
  )
    return false;
  try {
    if (value.application && applicationIssue(value.application, value.pages)) return false;
    if (projectShellIssue(value.shell, value.pages)) return false;
    return true;
  } catch {
    return false;
  }
};

export const isProjectLayoutEnabled = (manifest: ProjectManifest): boolean =>
  manifest.runtime === 'origamix' && manifest.layout.enabled;
