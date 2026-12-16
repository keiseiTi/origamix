import { Type, type Static } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
import {
  ApplicationConfigSchema,
  applicationIssue,
  defaultApplicationConfig,
} from './application.ts';
import { InitializationSchema } from './initialization.ts';
import { projectShellIssue, type ProjectSettings } from './project-shell.ts';

const strict = { additionalProperties: false, minProperties: 1 };
const fields = ApplicationConfigSchema.properties;
const pageId = Type.String({ pattern: '^page_[A-Za-z0-9_-]+$', maxLength: 128 });
export const ApplicationPatchSchema = Type.Object(
  {
    variables: Type.Optional(fields.variables),
    removeVariables: Type.Optional(
      Type.Array(Type.String({ minLength: 1, maxLength: 80 }), {
        maxItems: 200,
        uniqueItems: true,
      }),
    ),
    request: Type.Optional(Type.Partial(fields.request, strict)),
    auth: Type.Optional(Type.Partial(fields.auth, strict)),
    onInit: Type.Optional(Type.Union([InitializationSchema, Type.Null()])),
    loginPageId: Type.Optional(pageId),
    homePageId: Type.Optional(pageId),
  },
  strict,
);
export const ApplicationProposalSchema = Type.Object(
  {
    projectId: Type.String({ minLength: 1 }),
    manifestHash: Type.String({ minLength: 1 }),
    patch: ApplicationPatchSchema,
  },
  { additionalProperties: false },
);
export type ApplicationProposal = Static<typeof ApplicationProposalSchema>;

// Merge only explicit changes. The existing settings save performs the authoritative version and reference checks.
export const previewApplicationProposal = (
  settings: ProjectSettings,
  proposal: ApplicationProposal,
): ProjectSettings => {
  if (
    !Check(ApplicationProposalSchema, proposal) ||
    settings.projectId !== proposal.projectId ||
    settings.manifestHash !== proposal.manifestHash
  )
    throw new Error('项目配置已变化，请重新生成建议');
  const { patch } = proposal;
  const previous = settings.application ?? defaultApplicationConfig();
  const variables = new Map(previous.variables.map((entry) => [entry.name, entry]));
  const updates = patch.variables ?? [];
  if (new Set(updates.map((entry) => entry.name)).size !== updates.length)
    throw new Error('应用变量重复');
  for (const name of patch.removeVariables ?? []) {
    if (!variables.delete(name) || updates.some((entry) => entry.name === name))
      throw new Error('请检查待删除的应用变量');
  }
  for (const entry of updates) variables.set(entry.name, entry);
  const application = {
    ...previous,
    variables: [...variables.values()],
    request: { ...previous.request, ...patch.request },
    auth: { ...previous.auth, ...patch.auth },
  };
  if (patch.onInit === null) delete application.onInit;
  else if (patch.onInit) application.onInit = patch.onInit;
  const shell = { ...settings.shell };
  if (patch.loginPageId) shell.loginPageId = patch.loginPageId;
  if (patch.homePageId) shell.homePageId = patch.homePageId;
  const issue =
    projectShellIssue(shell, settings.pages) ??
    applicationIssue(application, settings.pages, shell);
  if (issue) throw new Error(issue);
  return { ...settings, application, shell };
};
