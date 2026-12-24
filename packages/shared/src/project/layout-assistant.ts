import { Type, type Static, type TSchema } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
import { InitialLayoutVariantSchema, ProjectRoutingSchema } from './project-routing.ts';
import { ProjectMenuItemSchema, ProjectShellSchema, projectShellIssue } from './project-shell.ts';

const pageId = Type.String({ pattern: '^page_[A-Za-z0-9_-]+$', maxLength: 128 });
const menuId = ProjectMenuItemSchema.properties.id;
const text = Type.String({ minLength: 1, maxLength: 4000 });

const operation = <K extends string, T extends Record<string, TSchema>>(kind: K, fields: T) =>
  Type.Object({ kind: Type.Literal(kind), ...fields }, { additionalProperties: false });

export const LayoutOperationSchema = Type.Union([
  operation('appearance', {
    title: Type.Optional(ProjectShellSchema.properties.title),
    logo: Type.Optional(ProjectShellSchema.properties.logo),
    variant: Type.Optional(InitialLayoutVariantSchema),
    enabled: Type.Optional(Type.Boolean()),
  }),
  operation('routing', { routing: ProjectRoutingSchema }),
  operation('pageSlot', {
    slot: Type.Union([
      Type.Literal('homePageId'),
      Type.Literal('notFoundPageId'),
      Type.Literal('loginPageId'),
    ]),
    pageId: Type.Union([pageId, Type.Null()]),
  }),
  operation('pageLayout', { pageId, enabled: Type.Boolean() }),
  operation('addMenuItem', { item: ProjectMenuItemSchema, beforeId: Type.Optional(menuId) }),
  operation('updateMenuItem', {
    id: menuId,
    title: Type.Optional(ProjectMenuItemSchema.properties.title),
    hidden: Type.Optional(Type.Boolean()),
    icon: Type.Optional(Type.Union([ProjectMenuItemSchema.properties.icon, Type.Null()])),
    pageId: Type.Optional(Type.Union([pageId, Type.Null()])),
  }),
  operation('moveMenuItem', {
    id: menuId,
    parentId: Type.Union([menuId, Type.Null()]),
    beforeId: Type.Optional(menuId),
  }),
  operation('removeMenuItem', { id: menuId }),
]);

const LayoutDraftSchema = Type.Object(
  {
    shell: ProjectShellSchema,
    layout: Type.Object(
      { enabled: Type.Boolean(), initialVariant: InitialLayoutVariantSchema },
      { additionalProperties: false },
    ),
    routing: ProjectRoutingSchema,
  },
  { additionalProperties: false },
);

export const LayoutAssistantRequestSchema = Type.Object(
  {
    projectId: Type.String({ pattern: '^project_[A-Za-z0-9_-]+$', maxLength: 128 }),
    draft: LayoutDraftSchema,
    message: text,
    history: Type.Array(
      Type.Object(
        {
          role: Type.Union([Type.Literal('user'), Type.Literal('assistant')]),
          text,
        },
        { additionalProperties: false },
      ),
      { maxItems: 8 },
    ),
  },
  { additionalProperties: false },
);

export const LayoutAssistantResultSchema = Type.Union([
  operation('answer', { text }),
  operation('clarification', { text }),
  operation('proposal', {
    text,
    operations: Type.Array(LayoutOperationSchema, { minItems: 1, maxItems: 100 }),
  }),
]);

export type LayoutDraft = Static<typeof LayoutDraftSchema>;
export type LayoutAssistantRequest = Static<typeof LayoutAssistantRequestSchema>;
export type LayoutAssistantResult = Static<typeof LayoutAssistantResultSchema>;

export const isLayoutAssistantResult = (value: unknown): value is LayoutAssistantResult =>
  Check(LayoutAssistantResultSchema, value);

type LayoutOperation = Static<typeof LayoutOperationSchema>;
type MenuItem = NonNullable<LayoutDraft['shell']['navigation']>[number];

const insertMenuItem = (items: MenuItem[], item: MenuItem, beforeId?: string) => {
  const before =
    beforeId === undefined
      ? items.length
      : items.findIndex(
          (candidate) => candidate.id === beforeId && candidate.parentId === item.parentId,
        );
  if (before === -1) throw new Error('菜单排序目标不存在或不在同一分组');
  items.splice(before, 0, item);
};

export const applyLayoutOperations = (
  draft: LayoutDraft,
  operations: readonly LayoutOperation[],
  pages: readonly { pageId: string }[],
): LayoutDraft => {
  const next = structuredClone(draft);
  const pageIds = new Set(pages.map((page) => page.pageId));
  for (const change of operations) {
    switch (change.kind) {
      case 'appearance':
        if (change.title !== undefined) next.shell.title = change.title;
        if (change.logo !== undefined) next.shell.logo = change.logo;
        if (change.variant !== undefined) next.layout.initialVariant = change.variant;
        if (change.enabled !== undefined) next.layout.enabled = change.enabled;
        break;
      case 'routing':
        next.routing = { ...change.routing };
        break;
      case 'pageSlot':
        if (change.pageId === null) delete next.shell[change.slot];
        else next.shell[change.slot] = change.pageId;
        break;
      case 'pageLayout':
        if (!pageIds.has(change.pageId)) throw new Error('布局操作引用的页面不存在');
        if (change.enabled) {
          next.shell.standalonePageIds = next.shell.standalonePageIds.filter(
            (id) => id !== change.pageId,
          );
        } else if (!next.shell.standalonePageIds.includes(change.pageId)) {
          next.shell.standalonePageIds.push(change.pageId);
        }
        break;
      case 'addMenuItem': {
        const items = (next.shell.navigation ??= []);
        if (items.some(({ id }) => id === change.item.id)) throw new Error('菜单标识已存在');
        insertMenuItem(items, { ...change.item }, change.beforeId);
        break;
      }
      case 'updateMenuItem':
      case 'moveMenuItem':
      case 'removeMenuItem': {
        const items = next.shell.navigation ?? [];
        const index = items.findIndex(({ id }) => id === change.id);
        const item = items[index];
        if (!item) throw new Error('操作的菜单项不存在');
        if (change.kind === 'updateMenuItem') {
          if (change.title !== undefined) item.title = change.title;
          if (change.icon === null) delete item.icon;
          else if (change.icon !== undefined) item.icon = change.icon;
          if (change.hidden !== undefined) item.hidden = change.hidden;
          if (change.pageId === null) delete item.pageId;
          else if (change.pageId !== undefined) item.pageId = change.pageId;
          break;
        }
        items.splice(index, 1);
        if (change.kind === 'moveMenuItem') {
          if (change.parentId === null) delete item.parentId;
          else item.parentId = change.parentId;
          insertMenuItem(items, item, change.beforeId);
        }
        break;
      }
    }
  }
  const issue = projectShellIssue(next.shell, pages);
  if (issue) throw new Error(issue);
  if (!Check(LayoutDraftSchema, next)) throw new Error('布局或路由配置无效');
  return next;
};
