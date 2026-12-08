import {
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
import type { AgentMessage, AgentRunStatus } from '@origamix/shared';

// mysql-web.ts owns bootstrapping and the physical DDL checks.
export const webVersion = mysqlTable('version', {
  id: tinyint().primaryKey(),
  version: int().notNull(),
  schemaDigest: char('schema_digest', { length: 64 }).notNull(),
});

export type WebModelSettingsScope = 'development' | 'production';

export const webModelSettings = mysqlTable('model_settings', {
  scope: varchar({ length: 16 }).$type<WebModelSettingsScope>().primaryKey(),
  model: varchar({ length: 128 }).notNull(),
  encryptedApiKey: text('encrypted_api_key'),
});

export const webProjects = mysqlTable('projects', {
  id: varchar({ length: 64 }).primaryKey(),
  code: varchar({ length: 128 }).notNull().unique(),
  configuration: json().$type<object>().notNull(),
  created_at: varchar({ length: 24 }).notNull(),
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
    projectId: varchar('project_id', { length: 64 }).notNull(),
    pageId: varchar('page_id', { length: 64 }).notNull(),
    kind: mysqlEnum(['working', 'revision', 'journal', 'agent_commit']).notNull(),
    recordId: varchar('record_id', { length: 128 }).notNull(),
    document: json().notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.pageId, table.kind, table.recordId] })],
);

export const webAgentRuns = mysqlTable(
  'agent_runs',
  {
    id: varchar({ length: 64 }).primaryKey(),
    projectId: varchar('project_id', { length: 64 }).notNull(),
    pageId: varchar('page_id', { length: 64 }).notNull(),
    clientRequestId: varchar('client_request_id', { length: 128 }).notNull(),
    status: varchar({ length: 24 }).$type<AgentRunStatus>().notNull(),
    document: json().notNull(),
  },
  (table) => [
    uniqueIndex('page_request').on(table.projectId, table.pageId, table.clientRequestId),
    index('run_status').on(table.status),
  ],
);

export const webConversations = mysqlTable(
  'conversations',
  {
    id: varchar({ length: 64 }).primaryKey(),
    projectId: varchar('project_id', { length: 64 }).notNull(),
    pageId: varchar('page_id', { length: 64 }).notNull(),
    updatedAt: varchar('updated_at', { length: 24 }).notNull(),
    document: json().notNull(),
  },
  (table) => [index('page_history').on(table.projectId, table.pageId, table.updatedAt)],
);

export const webMessages = mysqlTable(
  'messages',
  {
    id: varchar({ length: 64 }).primaryKey(),
    conversationId: varchar('conversation_id', { length: 64 }).notNull(),
    runId: varchar('run_id', { length: 64 }).notNull(),
    role: varchar({ length: 12 }).$type<AgentMessage['role']>().notNull(),
    sequence: int('sequence_no', { unsigned: true }).notNull(),
    document: json().notNull(),
  },
  (table) => [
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

export const webProjectAssistantRuns = mysqlTable(
  'project_assistant_runs',
  {
    projectId: varchar('project_id', { length: 64 }).notNull(),
    runId: varchar('run_id', { length: 64 }).notNull(),
    conversationId: varchar('conversation_id', { length: 64 }).notNull(),
    status: varchar({ length: 24 }).notNull(),
    createdAt: varchar('created_at', { length: 24 }).notNull(),
    document: json().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.runId] }),
    index('project_assistant_conversation').on(
      table.projectId,
      table.conversationId,
      table.createdAt,
    ),
  ],
);
