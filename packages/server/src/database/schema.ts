import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const apiProjects = sqliteTable('api_projects', {
  id: text().primaryKey(),
  document: text().notNull(),
});
export const apiInstallationIndex = sqliteTable('api_installation_index', {
  projectId: text('project_id').primaryKey(),
  sources: text().notNull(),
  checkedAt: text('checked_at').notNull(),
});
export const materialLibrary = sqliteTable('material_library', {
  id: text().primaryKey(),
  document: text().notNull(),
});
export const modelSettings = sqliteTable('model_settings', {
  scope: text('scope').primaryKey(),
  provider: text('provider').notNull(),
  model: text('model').notNull(),
  updatedAt: text('updated_at').notNull(),
});
export const modelProviderConfig = sqliteTable(
  'model_provider_config',
  {
    scope: text('scope').notNull(),
    provider: text('provider').notNull(),
    encryptedApiKey: text('encrypted_api_key').notNull(),
    workspaceId: text('workspace_id'),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.provider] })],
);

export const projects = sqliteTable(
  'projects',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    projectId: text('project_id').notNull(),
    path: text().notNull(),
    name: text().notNull(),
    status: integer().notNull().default(0),
    createdAt: text('created_at').notNull(),
    lastOpenedAt: text('last_opened_at').notNull(),
  },
  (table) => [
    uniqueIndex('projects_project_id_unique').on(table.projectId),
    uniqueIndex('projects_path_unique').on(table.path),
  ],
);

export const pages = sqliteTable(
  'pages',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    pageId: text('page_id').notNull(),
    projectId: integer('project_id').notNull(),
    slug: text().notNull(),
    name: text().notNull(),
    relativePath: text('relative_path').notNull(),
    status: integer().notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('pages_page_id_unique').on(table.pageId),
    uniqueIndex('idx_pages_project_slug').on(table.projectId, table.slug),
    index('idx_pages_project_id').on(table.projectId),
  ],
);

export const conversations = sqliteTable(
  'agent_conversations',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    projectId: integer('project_id').notNull(),
    pageId: integer('page_id'),
    scope: text('scope').notNull().default('page'),
    publicId: text('public_id'),

    title: text().notNull(),
    status: integer().notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
  },
  (table) => [
    uniqueIndex('project_thread').on(table.projectId, table.publicId),
    index('thread_recency').on(table.projectId, table.scope, table.updatedAt, table.publicId),
    index('idx_conversations_project_page').on(table.projectId, table.pageId, table.updatedAt),
  ],
);

export const messages = sqliteTable(
  'agent_messages',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    conversationId: integer('conversation_id').notNull(),
    runId: integer('run_id'),
    projectRunId: text('project_run_id'),
    role: text().notNull(),
    contentJson: text('content_json').notNull(),
    contentVersion: text('content_version').notNull().default('1'),
    status: integer().notNull(),
    sequence: integer().notNull(),
    errorCode: text('error_code'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('project_message_role').on(table.conversationId, table.projectRunId, table.role),
    uniqueIndex('idx_messages_conversation_sequence').on(table.conversationId, table.sequence),
    index('idx_messages_conversation_created').on(table.conversationId, table.createdAt),
    index('idx_messages_run_id').on(table.runId),
  ],
);

export const agentPageSchema = sqliteTable('agent_page_schema', {
  runId: text('run_id').primaryKey().notNull(),
  document: text('document').notNull(),
});
export const agentRuns = sqliteTable(
  'page_agent_runs',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    runId: text('run_id').notNull(),
    projectId: integer('project_id').notNull(),
    pageId: integer('page_id').notNull(),
    conversationId: integer('conversation_id').notNull(),
    userMessageId: integer('user_message_id').notNull(),
    clientRequestId: text('client_request_id').notNull(),
    baseWorkingVersion: integer('base_working_version').notNull(),
    resultWorkingVersion: integer('result_working_version'),
    resultWorkingHash: text('result_working_hash'),
    modelRef: text('model_ref').notNull(),
    runKind: text('run_kind').notNull().default('page_assistant'),
    status: integer().notNull(),
    outcome: text(),
    outcomeJson: text('outcome_json'),
    repairAttempts: integer('repair_attempts').notNull().default(0),
    operationCount: integer('operation_count'),
    operationDigest: text('operation_digest'),
    budgetJson: text('budget_json').notNull(),
    promptVersion: text('prompt_version').notNull(),
    policyVersion: text('policy_version').notNull(),
    toolsetVersion: text('toolset_version').notNull(),
    materialManifestVersion: text('material_manifest_version').notNull(),
    retryOfRunId: integer('retry_of_run_id'),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    modelCalls: integer('model_calls').notNull().default(0),
    toolCalls: integer('tool_calls').notNull().default(0),
    durationMs: integer('duration_ms'),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    failureStage: text('failure_stage'),
    recoveredCommit: integer('recovered_commit').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    finishedAt: text('finished_at'),
    reportedInputTokens: integer('reported_input_tokens').notNull().default(0),
    reportedOutputTokens: integer('reported_output_tokens').notNull().default(0),
    fullyReportedCalls: integer('fully_reported_calls').notNull().default(0),
    newConversation: integer('new_conversation').notNull().default(0),
    modelTurnsJson: text('model_turns_json'),
  },
  (table) => [
    uniqueIndex('agent_runs_run_id_unique').on(table.runId),
    uniqueIndex('idx_agent_runs_client_request').on(
      table.projectId,
      table.pageId,
      table.clientRequestId,
    ),
    index('idx_agent_runs_conversation_created').on(table.conversationId, table.createdAt),
    index('idx_agent_runs_created').on(table.createdAt),
    index('idx_agent_runs_recovery').on(table.status, table.updatedAt),
  ],
);

export const agentToolAudits = sqliteTable(
  'agent_tool_audits',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    runId: integer('run_id').notNull(),
    sequence: integer().notNull(),
    toolName: text('tool_name').notNull(),
    phase: text().notNull(),
    safeErrorCode: text('safe_error_code'),
    durationMs: integer('duration_ms').notNull(),
    operationCount: integer('operation_count'),
    operationTypeCountsJson: text('operation_type_counts_json'),
    operationDigest: text('operation_digest'),
    occurredAt: text('occurred_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_agent_tool_audits_run_sequence').on(table.runId, table.sequence),
    index('idx_agent_tool_audits_run').on(table.runId, table.occurredAt),
  ],
);

export const projectAgentRuns = sqliteTable(
  'project_agent_runs',
  {
    projectId: text('project_id').notNull(),
    runId: text('run_id').notNull(),
    conversationId: text('conversation_id').notNull(),
    status: text().notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    document: text({ mode: 'json' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.runId] }),
    index('project_agent_conversation').on(table.projectId, table.conversationId, table.createdAt),
  ],
);

export const projectAgentSteps = sqliteTable(
  'project_agent_steps',
  {
    projectId: text('project_id').notNull(),
    runId: text('run_id').notNull(),
    stepId: text('step_id').notNull(),
    position: integer('position').notNull(),
    status: text('status').notNull(),
    pageId: text('page_id'),
    pageRunId: text('page_run_id'),
    pageConversationId: text('page_conversation_id'),
    document: text({ mode: 'json' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.runId, table.stepId] }),
    index('project_step_page').on(table.projectId, table.pageId, table.pageRunId),
  ],
);
