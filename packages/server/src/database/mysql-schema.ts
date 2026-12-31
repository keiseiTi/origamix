import {
  longtext,
  bigint,
  char,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  tinyint,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import type { AgentMessage, AgentRunStatus, ProjectApiDocument } from '@origamix/shared';

// mysql-web.ts owns bootstrapping and the physical DDL checks.
export const webApiProjects = mysqlTable(
  'api_projects',
  {
    id: varchar({ length: 64 }).primaryKey(),
    workspaceId: varchar('workspace_id', { length: 128 }).notNull(),
    document: longtext().notNull(),
  },
  (t) => [index('api_workspace').on(t.workspaceId)],
);
export const webApiInstallations = mysqlTable('api_installations', {
  projectId: varchar('project_id', { length: 64 }).primaryKey(),
  document: longtext().notNull(),
});
export const webMaterialLibrary = mysqlTable(
  'material_library',
  {
    owner: varchar({ length: 128 }).notNull(),
    id: varchar({ length: 165 }).notNull(),
    document: longtext().notNull(),
  },
  (t) => [primaryKey({ columns: [t.owner, t.id] })],
);

export const webVersion = mysqlTable('version', {
  id: tinyint().primaryKey(),
  version: int().notNull(),
  schemaDigest: char('schema_digest', { length: 64 }).notNull(),
});

export const extensionVersions = mysqlTable('extension_versions', {
  name: varchar({ length: 64 }).primaryKey(),
  version: int().notNull(),
  digest: char({ length: 64 }).notNull(),
});
const owner = () => varchar('actor_key', { length: 257 }).notNull();
export type WebModelSettingsScope = 'development' | 'production';

export const webModelSettings = mysqlTable(
  'model_settings',
  {
    actorKey: owner(),
    scope: varchar('scope', { length: 16 }).$type<WebModelSettingsScope>().notNull(),
    provider: varchar('provider', { length: 100 }).notNull(),
    model: varchar('model', { length: 128 }).notNull(),
    updatedAt: varchar('updated_at', { length: 24 }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.actorKey] })],
);
export const modelProviderConfig = mysqlTable(
  'model_provider_config',
  {
    actorKey: owner(),
    scope: varchar('scope', { length: 16 }).$type<WebModelSettingsScope>().notNull(),
    provider: varchar('provider', { length: 100 }).notNull(),
    encryptedApiKey: text('encrypted_api_key').notNull(),
    workspaceId: varchar('workspace_id', { length: 63 }),
    updatedAt: varchar('updated_at', { length: 24 }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.actorKey, t.provider] })],
);

export const webProjects = mysqlTable(
  'projects',
  {
    id: varchar({ length: 64 }).primaryKey(),
    code: varchar({ length: 128 }).notNull(),
    workspace_id: varchar({ length: 128 }).notNull(),
    created_by: varchar({ length: 128 }).notNull(),
    configuration: json().$type<object>().notNull(),
    created_at: varchar({ length: 24 }).notNull(),
  },
  (t) => [uniqueIndex('workspace_code').on(t.workspace_id, t.code)],
);

export const webProjectApi = mysqlTable('project_api', {
  projectId: varchar('project_id', { length: 64 }).primaryKey(),
  document: json().$type<ProjectApiDocument>().notNull(),
});

export const webPages = mysqlTable(
  'pages',
  {
    id: varchar({ length: 64 }).primaryKey(),
    project_id: varchar({ length: 64 }).notNull(),
    slug: varchar({ length: 128 }).notNull(),
    name: varchar({ length: 80 }).notNull(),
    created_at: varchar({ length: 24 }).notNull(),
    updated_at: varchar({ length: 24 }).notNull(),
  },
  (table) => [uniqueIndex('project_slug').on(table.project_id, table.slug)],
);

export const webSchemaRecords = mysqlTable(
  'schema_records',
  {
    updatedBy: varchar('updated_by', { length: 128 }).notNull(),
    projectId: varchar('project_id', { length: 64 }).notNull(),
    pageId: varchar('page_id', { length: 64 }).notNull(),
    kind: mysqlEnum(['working', 'revision', 'journal', 'agent_commit']).notNull(),
    recordId: varchar('record_id', { length: 128 }).notNull(),
    document: json().notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.pageId, table.kind, table.recordId] })],
);

export const webAgentPageSchema = mysqlTable(
  'agent_page_schema',
  {
    actorKey: owner(),
    runId: varchar('run_id', { length: 64 }).notNull(),
    document: longtext().notNull(),
  },
  (t) => [primaryKey({ columns: [t.runId, t.actorKey] })],
);
export const webAgentRuns = mysqlTable(
  'page_agent_runs',
  {
    actorKey: owner(),
    id: varchar({ length: 64 }).primaryKey(),
    projectId: varchar('project_id', { length: 64 }).notNull(),
    pageId: varchar('page_id', { length: 64 }).notNull(),
    clientRequestId: varchar('client_request_id', { length: 128 }).notNull(),
    status: varchar({ length: 24 }).$type<AgentRunStatus>().notNull(),
    document: json().notNull(),
  },
  (table) => [
    uniqueIndex('page_request').on(
      table.projectId,
      table.actorKey,
      table.pageId,
      table.clientRequestId,
    ),
    index('run_status').on(table.status),
  ],
);

export const webConversations = mysqlTable(
  'agent_conversations',
  {
    actorKey: owner(),
    id: varchar({ length: 64 }).primaryKey(),
    projectId: varchar('project_id', { length: 64 }).notNull(),
    pageId: varchar('page_id', { length: 64 }),
    scope: varchar('scope', { length: 12 }).notNull().default('page'),
    publicId: varchar('public_id', { length: 64 }),

    updatedAt: varchar('updated_at', { length: 24 }).notNull(),
    document: json().notNull(),
  },
  (table) => [
    uniqueIndex('project_thread').on(table.projectId, table.actorKey, table.publicId),
    index('thread_recency').on(table.projectId, table.scope, table.updatedAt, table.publicId),
    index('page_history').on(table.projectId, table.pageId, table.updatedAt),
  ],
);

export const webMessages = mysqlTable(
  'agent_messages',
  {
    id: varchar({ length: 64 }).primaryKey(),
    conversationId: varchar('conversation_id', { length: 64 }).notNull(),
    runId: varchar('run_id', { length: 64 }),
    projectRunId: varchar('project_run_id', { length: 64 }),
    role: varchar({ length: 12 }).$type<AgentMessage['role']>().notNull(),
    sequence: int('sequence_no', { unsigned: true }).notNull(),
    document: json().notNull(),
  },
  (table) => [
    uniqueIndex('project_message_role').on(table.conversationId, table.projectRunId, table.role),
    uniqueIndex('conversation_sequence').on(table.conversationId, table.sequence),
    uniqueIndex('run_role').on(table.runId, table.role),
  ],
);

export const webToolAudits = mysqlTable(
  'tool_audits',
  {
    id: bigint({ mode: 'bigint', unsigned: true }).autoincrement().primaryKey(),
    runId: varchar('run_id', { length: 64 }).notNull(),
    document: json().notNull(),
  },
  (table) => [index('by_run').on(table.runId, table.id)],
);

export const webProjectAgentRuns = mysqlTable(
  'project_agent_runs',
  {
    actorKey: owner(),
    projectId: varchar('project_id', { length: 64 }).notNull(),
    runId: varchar('run_id', { length: 64 }).notNull(),
    conversationId: varchar('conversation_id', { length: 64 }).notNull(),
    status: varchar({ length: 24 }).notNull(),
    createdAt: varchar('created_at', { length: 24 }).notNull(),
    updatedAt: varchar('updated_at', { length: 24 }).notNull(),
    document: json().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.actorKey, table.runId] }),
    index('project_agent_conversation').on(table.projectId, table.conversationId, table.createdAt),
  ],
);

export const webProjectAgentSteps = mysqlTable(
  'project_agent_steps',
  {
    actorKey: owner(),
    projectId: varchar('project_id', { length: 64 }).notNull(),
    runId: varchar('run_id', { length: 64 }).notNull(),
    stepId: varchar('step_id', { length: 64 }).notNull(),
    position: int('position').notNull(),
    status: varchar('status', { length: 24 }).notNull(),
    pageId: varchar('page_id', { length: 128 }),
    pageRunId: varchar('page_run_id', { length: 128 }),
    pageConversationId: varchar('page_conversation_id', { length: 128 }),
    document: json().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.actorKey, table.runId, table.stepId] }),
    index('project_step_page').on(table.projectId, table.pageId, table.pageRunId),
  ],
);
