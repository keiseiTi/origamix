import { DatabaseSync } from 'node:sqlite';
import { deepStrictEqual } from 'node:assert';

export const schemaSql = `
CREATE TABLE model_settings ( scope text PRIMARY KEY, provider text NOT NULL, model text NOT NULL, updated_at text NOT NULL );
CREATE TABLE model_provider_config ( scope text NOT NULL, provider text NOT NULL, encrypted_api_key text NOT NULL, workspace_id text, updated_at text NOT NULL, PRIMARY KEY(scope, provider) );
CREATE TABLE page_agent_runs ( id integer PRIMARY KEY AUTOINCREMENT, run_id text NOT NULL, project_id integer NOT NULL, page_id integer NOT NULL, conversation_id integer NOT NULL, user_message_id integer NOT NULL, client_request_id text NOT NULL, base_working_version integer NOT NULL, result_working_version integer, result_working_hash text, model_ref text NOT NULL, run_kind text DEFAULT 'page_assistant' NOT NULL, status integer NOT NULL, outcome text, outcome_json text, repair_attempts integer DEFAULT 0 NOT NULL, operation_count integer, operation_digest text, budget_json text NOT NULL, prompt_version text NOT NULL, policy_version text NOT NULL, toolset_version text NOT NULL, material_manifest_version text NOT NULL, retry_of_run_id integer, input_tokens integer DEFAULT 0 NOT NULL, output_tokens integer DEFAULT 0 NOT NULL, model_calls integer DEFAULT 0 NOT NULL, tool_calls integer DEFAULT 0 NOT NULL, duration_ms integer, error_code text, error_message text, failure_stage text, recovered_commit integer DEFAULT 0 NOT NULL, created_at text NOT NULL, updated_at text NOT NULL, finished_at text, reported_input_tokens integer DEFAULT 0 NOT NULL, reported_output_tokens integer DEFAULT 0 NOT NULL, fully_reported_calls integer DEFAULT 0 NOT NULL, new_conversation integer DEFAULT 0 NOT NULL, model_turns_json text );
CREATE TABLE agent_tool_audits ( id integer PRIMARY KEY AUTOINCREMENT, run_id integer NOT NULL, sequence integer NOT NULL, tool_name text NOT NULL, phase text NOT NULL, safe_error_code text, duration_ms integer NOT NULL, operation_count integer, operation_type_counts_json text, operation_digest text, occurred_at text NOT NULL );
CREATE TABLE agent_conversations ( id integer PRIMARY KEY AUTOINCREMENT, project_id integer NOT NULL, page_id integer, scope text DEFAULT 'page' NOT NULL, public_id text, title text NOT NULL, status integer DEFAULT 0 NOT NULL, created_at text NOT NULL, updated_at text NOT NULL, deleted_at text );
CREATE TABLE agent_messages ( id integer PRIMARY KEY AUTOINCREMENT, conversation_id integer NOT NULL, run_id integer, project_run_id text, role text NOT NULL, content_json text NOT NULL, content_version text DEFAULT '1' NOT NULL, status integer NOT NULL, sequence integer NOT NULL, error_code text, created_at text NOT NULL, updated_at text NOT NULL );
CREATE TABLE pages ( id integer PRIMARY KEY AUTOINCREMENT, page_id text NOT NULL, project_id integer NOT NULL, slug text NOT NULL, name text NOT NULL, relative_path text NOT NULL, status integer DEFAULT 0 NOT NULL, created_at text NOT NULL, updated_at text NOT NULL );
CREATE TABLE project_agent_runs ( project_id text NOT NULL, run_id text NOT NULL, conversation_id text NOT NULL, status text NOT NULL, created_at text NOT NULL, updated_at text NOT NULL, document text NOT NULL, PRIMARY KEY(project_id, run_id) );
CREATE TABLE project_agent_steps ( project_id text NOT NULL, run_id text NOT NULL, step_id text NOT NULL, position integer NOT NULL, status text NOT NULL, page_id text, page_run_id text, page_conversation_id text, document text NOT NULL, PRIMARY KEY(project_id, run_id, step_id) );
CREATE TABLE projects ( id integer PRIMARY KEY AUTOINCREMENT, project_id text NOT NULL, path text NOT NULL, name text NOT NULL, status integer DEFAULT 0 NOT NULL, created_at text NOT NULL, last_opened_at text NOT NULL );
CREATE UNIQUE INDEX agent_runs_run_id_unique ON page_agent_runs (run_id);
CREATE UNIQUE INDEX idx_agent_runs_client_request ON page_agent_runs (project_id,page_id,client_request_id);
CREATE INDEX idx_agent_runs_conversation_created ON page_agent_runs (conversation_id,created_at);
CREATE INDEX idx_agent_runs_created ON page_agent_runs (created_at);
CREATE INDEX idx_agent_runs_recovery ON page_agent_runs (status,updated_at);
CREATE UNIQUE INDEX idx_agent_tool_audits_run_sequence ON agent_tool_audits (run_id,sequence);
CREATE INDEX idx_agent_tool_audits_run ON agent_tool_audits (run_id,occurred_at);
CREATE UNIQUE INDEX project_thread ON agent_conversations (project_id,public_id);
CREATE INDEX thread_recency ON agent_conversations (project_id,scope,updated_at,public_id);
CREATE INDEX idx_conversations_project_page ON agent_conversations (project_id,page_id,updated_at);
CREATE UNIQUE INDEX project_message_role ON agent_messages (conversation_id,project_run_id,role);
CREATE UNIQUE INDEX idx_messages_conversation_sequence ON agent_messages (conversation_id,sequence);
CREATE INDEX idx_messages_conversation_created ON agent_messages (conversation_id,created_at);
CREATE INDEX idx_messages_run_id ON agent_messages (run_id);
CREATE UNIQUE INDEX pages_page_id_unique ON pages (page_id);
CREATE UNIQUE INDEX idx_pages_project_slug ON pages (project_id,slug);
CREATE INDEX idx_pages_project_id ON pages (project_id);
CREATE INDEX project_agent_conversation ON project_agent_runs (project_id,conversation_id,created_at);
CREATE INDEX project_step_page ON project_agent_steps (project_id,page_id,page_run_id);
CREATE UNIQUE INDEX projects_project_id_unique ON projects (project_id);
CREATE UNIQUE INDEX projects_path_unique ON projects (path);
`;

export const assertSchemaSafety = (sql: string): void => {
  if (/\b(foreign\s+key|references)\b/i.test(sql)) throw new Error('数据库结构不能包含外键约束');
};

export class IncompatibleDatabaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IncompatibleDatabaseError';
  }
}

export const currentUserTables = (connection: DatabaseSync): string[] =>
  (
    connection
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all() as Array<{ name: string }>
  ).map(({ name }) => name);

const tableColumns = (connection: DatabaseSync, table: string) =>
  connection.prepare('SELECT * FROM pragma_table_info(?) ORDER BY cid').all(table);

const uniqueIndexes = (connection: DatabaseSync, table: string) => {
  const indexes = connection
    .prepare('SELECT name, partial FROM pragma_index_list(?) WHERE "unique" = 1 ORDER BY name')
    .all(table) as { name: string; partial: number }[];
  const columns = connection.prepare('SELECT * FROM pragma_index_xinfo(?) ORDER BY seqno');
  return new Map(
    indexes.map(({ name, partial }) => [name, { partial, columns: columns.all(name) }]),
  );
};

const readSchemaContract = () => {
  const reference = new DatabaseSync(':memory:');
  try {
    assertSchemaSafety(schemaSql);
    reference.exec(schemaSql);
    return currentUserTables(reference).map((table) => ({
      table,
      columns: tableColumns(reference, table),
      indexes: uniqueIndexes(reference, table),
    }));
  } finally {
    reference.close();
  }
};

const expectedSchema = readSchemaContract();

const assertSchema = (connection: DatabaseSync, previous = false): void => {
  const actualTables = currentUserTables(connection);
  const expectedTables = expectedSchema.map(({ table }) => table);
  if (JSON.stringify(actualTables) !== JSON.stringify(expectedTables))
    throw new IncompatibleDatabaseError('数据库结构与当前版本不兼容');
  for (const { table, columns, indexes } of expectedSchema) {
    if (connection.prepare('SELECT 1 FROM pragma_foreign_key_list(?) LIMIT 1').get(table))
      throw new Error(`数据库表 ${table} 包含禁止的外键`);
    const actualIndexes = uniqueIndexes(connection, table);
    try {
      const expected = previous && table === 'page_agent_runs' ? columns.slice(0, -1) : columns;
      deepStrictEqual(tableColumns(connection, table), expected);
      for (const [name, expected] of indexes) deepStrictEqual(actualIndexes.get(name), expected);
    } catch {
      throw new IncompatibleDatabaseError(`数据库表 ${table} 的列或唯一索引与当前版本不兼容`);
    }
  }
};

export const assertCurrentSchema = (connection: DatabaseSync) => assertSchema(connection);
export const DATABASE_VERSION = 2;
/** Create or validate the current SQLite schema. */
export const initializeDatabase = (connection: DatabaseSync): void => {
  const version = (connection.prepare('PRAGMA user_version').get() as { user_version: number })
    .user_version;
  const empty = currentUserTables(connection).length === 0;
  if (!empty) {
    if (version === 0) throw new Error('数据库缺少版本信息');
    if (version === 1) {
      connection.exec('BEGIN IMMEDIATE');
      try {
        assertSchema(connection, true);
        connection.exec('ALTER TABLE page_agent_runs ADD COLUMN model_turns_json text');
        assertCurrentSchema(connection);
        connection.exec('PRAGMA user_version = 2');
        connection.exec('COMMIT');
      } catch (error) {
        connection.exec('ROLLBACK');
        throw error;
      }
      return;
    }
    if (version !== DATABASE_VERSION) throw new Error('数据库版本不受当前应用支持');
    assertCurrentSchema(connection);
    return;
  }
  if (version !== 0) throw new Error('数据库版本记录与结构不一致');
  connection.exec('BEGIN IMMEDIATE');
  try {
    connection.exec(schemaSql);
    connection.exec(`PRAGMA user_version = ${DATABASE_VERSION}`);
    assertCurrentSchema(connection);
    connection.exec('COMMIT');
  } catch (error) {
    connection.exec('ROLLBACK');
    throw error;
  }
};
