import { Type, type Static } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
import {
  ApplicationConfigSchema,
  applicationIssue,
  defaultApplicationConfig,
} from './application.ts';
import { LayoutOperationSchema, applyLayoutOperations } from './layout-assistant.ts';
import { InitializationSchema, type Initialization } from './initialization.ts';
import { type ProjectSettings } from './project-shell.ts';

const strict = { additionalProperties: false, minProperties: 1 };
const fields = ApplicationConfigSchema.properties;
const pageId = Type.String({ pattern: '^page_[A-Za-z0-9_-]+$', maxLength: 128 });
const role = Type.Optional(Type.Union([pageId, Type.Null()]));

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
    appendInit: Type.Optional(InitializationSchema),
    loginPageId: role,
    homePageId: role,
    notFoundPageId: role,
    layoutOperations: Type.Optional(
      Type.Array(LayoutOperationSchema, { minItems: 1, maxItems: 100 }),
    ),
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

// Keep existing scripts local. A single exit is required to avoid changing branch semantics.
const appendInitialization = (
  original: Initialization | undefined,
  addition: Initialization,
): Initialization => {
  if (!original) return addition;
  const init = structuredClone(original);
  const nodes = init.flow.nodes;
  const ends = Object.values(nodes).filter((node) => !node.next.length);
  const start = addition.flow.nodes[addition.flow.startId];
  if (
    ends.length !== 1 ||
    ends[0]!.type === 'condition' ||
    start?.type !== 'start' ||
    start.id !== addition.flow.startId ||
    start.prev.length ||
    start.next.length !== 1
  )
    throw new Error('追加初始化需要唯一出口和一个起始后继节点');
  const end = ends[0]!;
  const first = addition.flow.nodes[start.next[0]!];
  if (
    !Object.hasOwn(addition.flow.nodes, start.next[0]!) ||
    !first ||
    first.id !== start.next[0] ||
    first.prev.length !== 1 ||
    first.prev[0] !== start.id
  )
    throw new Error('初始化追加节点连线无效');
  for (const [id, node] of Object.entries(addition.flow.nodes)) {
    if (id === addition.flow.startId) continue;
    if (id in nodes) throw new Error('追加节点标识已存在');
    nodes[id] = node === first ? { ...node, prev: [end.id] } : node;
  }
  end.next = [first.id];
  return init;
};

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
  if (patch.appendInit) {
    if (patch.onInit !== undefined) throw new Error('不能同时替换和追加初始化');
    application.onInit = appendInitialization(previous.onInit, patch.appendInit);
  }
  const operations = [...(patch.layoutOperations ?? [])];
  for (const slot of ['loginPageId', 'homePageId', 'notFoundPageId'] as const) {
    const value = patch[slot];
    if (value === undefined) continue;
    if (operations.some((op) => op.kind === 'pageSlot' && op.slot === slot))
      throw new Error('页面角色重复配置');
    operations.push({ kind: 'pageSlot', slot, pageId: value });
  }
  const layoutDraft = applyLayoutOperations(
    { shell: settings.shell, layout: settings.layout, routing: settings.routing },
    operations,
    settings.pages,
  );
  const issue = applicationIssue(application, settings.pages, layoutDraft.shell);
  if (issue) throw new Error(issue);
  const touchesApp =
    patch.variables ||
    patch.removeVariables ||
    patch.request ||
    patch.auth ||
    patch.onInit !== undefined ||
    patch.appendInit;
  return { ...settings, ...layoutDraft, ...(touchesApp ? { application } : {}) };
};
