import { eq } from 'drizzle-orm';
import { extensionVersions, webVersion } from './mysql-schema';
import { drizzle } from 'drizzle-orm/mysql2';
import { createPool, type Pool, type PoolConnection, type RowDataPacket } from 'mysql2/promise';

import { createHash } from 'node:crypto';

// Bind Drizzle to the same mysql2 connection that owns any project row lock.
export const webQueries = (client: Pool | PoolConnection) =>
  drizzle({ client, paramsInErrors: false });

export type WebTransaction = Pick<
  ReturnType<typeof webQueries>,
  'select' | 'insert' | 'update' | 'delete'
>;
export const isMysqlDuplicate = (error: unknown): boolean => {
  for (let current = error; current instanceof Error; current = current.cause) {
    if ('code' in current && current.code === 'ER_DUP_ENTRY') return true;
  }
  return false;
};

const version = 1;
const versionTable = 'version';
const versionDdl = `CREATE TABLE \`${versionTable}\` (
  id TINYINT PRIMARY KEY, version INT NOT NULL, schema_digest CHAR(64) CHARACTER SET ascii NOT NULL
) ENGINE=InnoDB`;
const tables = [
  'CREATE TABLE api_projects (id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY, workspace_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, document LONGTEXT NOT NULL, KEY api_workspace(workspace_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
  'CREATE TABLE api_installations (project_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY, document LONGTEXT NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
  'CREATE TABLE material_library (owner VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, id VARCHAR(165) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, document LONGTEXT NOT NULL, PRIMARY KEY(owner,id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
  'CREATE TABLE extension_versions (name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY, version INT NOT NULL, digest CHAR(64) CHARACTER SET ascii NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin',
  'CREATE TABLE agent_page_schema (actor_key VARCHAR(257) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, run_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, document LONGTEXT NOT NULL, PRIMARY KEY(run_id,actor_key)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin',
  `CREATE TABLE project_agent_steps (actor_key VARCHAR(257) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    project_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    run_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    step_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    position INT NOT NULL,
    status VARCHAR(24) NOT NULL,
    page_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin,
    page_run_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin,
    page_conversation_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin,
    document JSON NOT NULL,
    PRIMARY KEY (project_id, actor_key, run_id, step_id),
    KEY project_step_page (project_id, page_id, page_run_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE project_agent_runs (actor_key VARCHAR(257) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    project_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    run_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    conversation_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    status VARCHAR(24) CHARACTER SET ascii NOT NULL,
    created_at VARCHAR(24) NOT NULL,
    updated_at VARCHAR(24) NOT NULL,
    document JSON NOT NULL,
    PRIMARY KEY (project_id, actor_key, run_id),
    KEY project_agent_conversation (project_id, conversation_id, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

  `CREATE TABLE projects (
    id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    code VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    workspace_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    created_by VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    UNIQUE KEY workspace_code (workspace_id,code),
    configuration JSON NOT NULL,
    created_at VARCHAR(24) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE project_api (
    project_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    document JSON NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE pages (
    id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    project_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    slug VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    name VARCHAR(80) NOT NULL,
    created_at VARCHAR(24) NOT NULL,
    updated_at VARCHAR(24) NOT NULL,
    UNIQUE KEY project_slug (project_id, slug)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE schema_records (updated_by VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    project_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    page_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    kind ENUM('working', 'revision', 'journal', 'agent_commit') NOT NULL,
    record_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    document JSON NOT NULL,
    PRIMARY KEY (project_id, page_id, kind, record_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE page_agent_runs (actor_key VARCHAR(257) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    project_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    page_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    client_request_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    status VARCHAR(24) CHARACTER SET ascii NOT NULL,
    document JSON NOT NULL,
    UNIQUE KEY page_request (project_id, actor_key,page_id, client_request_id),
    KEY run_status (status)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE agent_conversations (actor_key VARCHAR(257) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    project_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    page_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin,
    scope VARCHAR(12) NOT NULL DEFAULT 'page',
    public_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin,
    updated_at VARCHAR(24) NOT NULL,
    document JSON NOT NULL,
    UNIQUE KEY project_thread(project_id,actor_key,public_id),
    KEY thread_recency(project_id,scope,updated_at,public_id),
    KEY page_history (project_id, page_id, updated_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE agent_messages (
    id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    conversation_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    run_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin,
    project_run_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin,
    role VARCHAR(12) CHARACTER SET ascii NOT NULL,
    sequence_no INT UNSIGNED NOT NULL,
    document JSON NOT NULL,
    UNIQUE KEY conversation_sequence (conversation_id, sequence_no),
    UNIQUE KEY project_message_role(conversation_id,project_run_id,role),
    UNIQUE KEY run_role (run_id, role)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE tool_audits (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    run_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    document JSON NOT NULL,
    KEY by_run (run_id, id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE model_provider_config (actor_key VARCHAR(257) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    scope varchar(16) NOT NULL,
    provider varchar(100) NOT NULL,
    encrypted_api_key text NOT NULL,
    workspace_id varchar(63),
    updated_at varchar(24) NOT NULL,
    PRIMARY KEY (scope,actor_key, provider)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
  `CREATE TABLE model_settings (actor_key VARCHAR(257) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    scope varchar(16) NOT NULL,
    provider varchar(100) NOT NULL,
    model varchar(128) NOT NULL,
    updated_at varchar(24) NOT NULL,
    PRIMARY KEY (scope,actor_key)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
];

const tableNames = [versionTable, ...tables.map((sql) => sql.split(' ')[2])].sort();

const schemaDigest = async (
  connection: PoolConnection,
  names?: readonly string[],
): Promise<string> => {
  const hash = createHash('sha256').update(JSON.stringify(names ?? [versionDdl, ...tables]));
  for (const name of names ?? tableNames) {
    const [rows] = await connection.query<(RowDataPacket & { 'Create Table': string })[]>(
      `SHOW CREATE TABLE \`${name}\``,
    );
    hash.update(rows[0]['Create Table'].replace(/ AUTO_INCREMENT=\d+/g, ''));
  }
  return hash.digest('hex');
};

export interface DatabaseExtension {
  readonly name: string;
  readonly version: number;
  readonly tables: readonly string[];
  beforeProjectDelete?: (transaction: WebTransaction, projectId: string) => Promise<void>;
  initialize: (connection: PoolConnection) => Promise<void>;
}

const listTables = async (connection: PoolConnection) => {
  const [found] = await connection.query<(RowDataPacket & { name: string })[]>(
    `SELECT TABLE_NAME AS name FROM INFORMATION_SCHEMA.TABLES
     WHERE TABLE_SCHEMA = DATABASE()`,
  );
  return found.map(({ name }) => name).sort();
};
const initializeWebDatabase = async (
  connection: PoolConnection,
  extensions: readonly DatabaseExtension[],
): Promise<void> => {
  if (
    extensions.some(
      (extension) =>
        !Number.isInteger(extension.version) ||
        extension.version < 1 ||
        extension.version > 2147483647,
    )
  )
    throw new Error('扩展版本必须为正整数');
  const extra = extensions.flatMap((extension) => extension.tables);
  if (
    new Set(extensions.map((e) => e.name)).size !== extensions.length ||
    extensions.some((e) => !/^([a-z][a-z0-9_-]{0,63})$/.test(e.name) || !e.tables.length) ||
    new Set(extra).size !== extra.length ||
    extra.some((name) => !/^ext_[a-z][a-z0-9_]{0,59}$/.test(name) || tableNames.includes(name))
  )
    throw new Error('扩展数据表名称无效或重复');
  const existing = await listTables(connection);
  const names = existing.filter((name) => !extra.includes(name));

  if (!existing.length) {
    await connection.query(versionDdl);
    for (const sql of tables) await connection.query(sql);
    await webQueries(connection)
      .insert(webVersion)
      .values({ id: 1, version, schemaDigest: await schemaDigest(connection) });
  } else {
    if (!names.includes(versionTable)) throw new Error('Web MySQL 数据库缺少版本信息');
    const [marker] = await webQueries(connection)
      .select()
      .from(webVersion)
      .where(eq(webVersion.id, 1));
    if (!marker) throw new Error('Web MySQL 数据库缺少版本信息');
    if (marker.version !== version) throw new Error('Web MySQL 数据库版本不受当前应用支持');
    if (
      JSON.stringify(names) !== JSON.stringify(tableNames) ||
      marker.schemaDigest !== (await schemaDigest(connection))
    )
      throw new Error('Web MySQL 数据库结构与当前版本不一致');
  }
  const db = webQueries(connection);
  const markers = await db.select().from(extensionVersions);
  const pending = new Set(extensions);
  const digests = new Map<string, string>();
  for (const marker of markers) {
    const extension = extensions.find((e) => e.name === marker.name);
    if (
      !extension ||
      marker.version !== extension.version ||
      !extension.tables.every((name) => existing.includes(name)) ||
      marker.digest !== (await schemaDigest(connection, [...extension.tables].sort()))
    )
      throw new Error('Web MySQL 扩展版本或结构不一致');
    pending.delete(extension);
    digests.set(extension.name, marker.digest);
  }
  // Never adopt unversioned tables left by an interrupted DDL sequence.
  for (const extension of pending)
    if (extension.tables.some((name) => existing.includes(name)))
      throw new Error('扩展表缺少版本信息');
  const before = await schemaDigest(connection);
  for (const extension of pending) {
    await extension.initialize(connection);
    digests.set(extension.name, await schemaDigest(connection, [...extension.tables].sort()));
  }
  for (const extension of extensions)
    if (
      digests.get(extension.name) !== (await schemaDigest(connection, [...extension.tables].sort()))
    )
      throw new Error('扩展表结构被修改');
  if (
    JSON.stringify(await listTables(connection)) !==
      JSON.stringify([...tableNames, ...extra].sort()) ||
    before !== (await schemaDigest(connection))
  )
    throw new Error('Web MySQL 扩展数据库结构不一致');
  if (pending.size)
    await db
      .insert(extensionVersions)
      .values(
        [...pending].map(({ name, version }) => ({ name, version, digest: digests.get(name)! })),
      );
};

const databaseStartupError = (error: unknown): unknown => {
  const code = error instanceof Error && 'code' in error ? String(error.code) : undefined;
  return code ? new Error(`无法初始化 Web MySQL 数据库（${code}）`) : error;
};

export const openWebDatabase = async (
  uri: string,
  extensions: readonly DatabaseExtension[] = [],
): Promise<Pool> => {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    throw new Error('ORIGAMIX_WEB_MYSQL_URL 格式无效');
  }
  if (url.protocol !== 'mysql:' || !/^\/[a-zA-Z0-9_]+$/.test(url.pathname))
    throw new Error('ORIGAMIX_WEB_MYSQL_URL 需要指定 MySQL 数据库');
  const pool = createPool({
    uri,
    charset: 'utf8mb4',
    connectionLimit: 8,
    connectTimeout: 5000,
  });
  try {
    const connection = await pool.getConnection();
    try {
      const lock = createHash('sha256').update(`origamix-schema:${url.pathname}`).digest('hex');
      const [rows] = await connection.execute<(RowDataPacket & { acquired: number })[]>(
        'SELECT GET_LOCK(?, 0) AS acquired',
        [lock],
      );
      if (rows[0].acquired !== 1) throw new Error('Web MySQL 数据库正在初始化');
      await initializeWebDatabase(connection, extensions);
    } finally {
      connection.destroy();
    }
  } catch (error) {
    await pool.end();
    throw databaseStartupError(error);
  }
  return pool;
};

export const inWebTransaction = async <T>(
  pool: Pool,
  action: (connection: PoolConnection) => Promise<T>,
): Promise<T> => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await action(connection);
    await connection.commit();
    return result;
  } catch (error) {
    try {
      await connection.rollback();
    } catch {
      connection.destroy();
    }
    throw error;
  } finally {
    connection.release();
  }
};
