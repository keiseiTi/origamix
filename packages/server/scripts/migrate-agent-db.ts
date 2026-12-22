import { backup, DatabaseSync } from 'node:sqlite';
import { chmodSync, linkSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { createConnection, type RowDataPacket } from 'mysql2/promise';
import { isProjectAgentRun, type ProjectAgentRun } from '@origamix/shared';
import { ApplicationDatabase } from '../src/database/database';
import { openWebDatabase, webQueries } from '../src/database/mysql-web';
import type { ProjectAgentRepository } from '../src/agent/project/persistence/project-agent-repository';
import { mysqlProjectAgentRepository } from '../src/agent/project/persistence/mysql-project-agent-repository';
import { sqliteProjectAgentRepository } from '../src/agent/project/persistence/sqlite-project-agent-repository';

const rename: Record<string, string> = {
  messages: 'agent_messages',
  conversations: 'agent_conversations',
  agent_runs: 'page_agent_runs',
};
const common = ['projects', 'pages', 'conversations', 'messages', 'agent_runs'];
const quote = (s: string) => '\x60' + s.replaceAll('\x60', '\x60\x60') + '\x60';
const check = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message);
};
const order =
  'SELECT project_id,run_id,conversation_id,status,created_at,document FROM project_agent_runs ORDER BY project_id,conversation_id,created_at,run_id';
const readRuns = (rows: Record<string, unknown>[]) =>
  rows.map((row) => {
    const run: unknown = typeof row.document === 'string' ? JSON.parse(row.document) : row.document;
    if (
      !isProjectAgentRun(run) ||
      run.projectId !== row.project_id ||
      run.runId !== row.run_id ||
      run.conversationId !== row.conversation_id ||
      run.createdAt !== row.created_at ||
      run.status !== row.status
    )
      throw new Error('项目运行记录无效或已是新结构');
    return run;
  });
const replay = async (store: ProjectAgentRepository, runs: ProjectAgentRun[]) => {
  for (const run of runs) await store.insert(run);
  for (const run of runs)
    check(isDeepStrictEqual(run, await store.get(run.projectId, run.runId)), '项目运行回读不一致');
};
const tablesFor = (web: boolean) => [
  ...common,
  ...(web ? ['schema_records', 'model_settings', 'tool_audits'] : ['agent_tool_audits']),
];
const validateTables = (names: string[], web: boolean) => {
  const wanted = [...tablesFor(web), 'project_agent_runs', ...(web ? ['version'] : [])];
  check(isDeepStrictEqual(names.sort(), wanted.sort()), '源库表结构不匹配，仅支持旧版 v1 数据库');
};
const summarize = (runs: ProjectAgentRun[]) =>
  console.log(
    '项目会话',
    new Set(runs.map((r) => JSON.stringify([r.projectId, r.conversationId]))).size,
    '消息',
    runs.length * 2,
    '运行',
    runs.length,
    '步骤',
    runs.reduce((n, r) => n + r.steps.length, 0),
  );
const sqlite = async (source: string, output?: string) => {
  if (output)
    check(
      !['', '-wal', '-shm', '-journal'].some((ext) => existsSync(output + ext)),
      '目标库或其日志已经存在',
    );
  const dir = mkdtempSync(join(output ? dirname(output) : tmpdir(), '.origamix-migration-'));
  const snapshot = join(dir, 'snapshot.db'),
    target = join(dir, 'target.db');
  try {
    const src = new DatabaseSync(source, { readOnly: true });
    try {
      await backup(src, snapshot);
    } finally {
      src.close();
    }
    const db = new ApplicationDatabase(target);
    const conn = db.connection;
    try {
      conn.prepare('ATTACH DATABASE ? AS legacy').run(snapshot);
      check(
        conn.prepare('PRAGMA legacy.user_version').get()?.user_version === 1,
        '源库版本不是 v1',
      );
      validateTables(
        conn
          .prepare(
            "SELECT name FROM legacy.sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'",
          )
          .all()
          .map((row) => String(row.name)),
        false,
      );
      const runs = readRuns(
        conn
          .prepare(order.replace('FROM project_agent_runs', 'FROM legacy.project_agent_runs'))
          .all(),
      );
      db.transaction(() => {
        for (const name of tablesFor(false)) {
          const dest = rename[name] ?? name;
          const columns = conn
            .prepare('PRAGMA legacy.table_info(' + quote(name) + ')')
            .all()
            .map((r) => quote(String(r.name)))
            .join(',');
          const from = 'legacy.' + quote(name);
          conn.exec(
            'INSERT INTO main.' +
              quote(dest) +
              ' (' +
              columns +
              ') SELECT ' +
              columns +
              ' FROM ' +
              from,
          );
          const n = conn.prepare('SELECT count(*) n FROM ' + from).get()?.n;
          check(
            n === conn.prepare('SELECT count(*) n FROM main.' + quote(dest)).get()?.n,
            '行数不一致 ' + name,
          );
          check(
            !conn
              .prepare(
                'SELECT ' +
                  columns +
                  ' FROM ' +
                  from +
                  ' EXCEPT SELECT ' +
                  columns +
                  ' FROM main.' +
                  quote(dest) +
                  ' LIMIT 1',
              )
              .get(),
            '内容不一致 ' + name,
          );
          console.log(dest, n);
          // Preserve deleted IDs above the highest surviving row.
          const seq = conn.prepare('SELECT seq FROM legacy.sqlite_sequence WHERE name=?').get(name);
          if (seq) {
            conn.prepare('DELETE FROM main.sqlite_sequence WHERE name=?').run(dest);
            conn
              .prepare('INSERT INTO main.sqlite_sequence(name,seq) VALUES(?,?)')
              .run(dest, seq.seq);
          }
        }
      });
      check(
        !conn
          .prepare(
            `SELECT 1 FROM agent_messages m LEFT JOIN agent_conversations c ON c.id=m.conversation_id WHERE c.id IS NULL LIMIT 1`,
          )
          .get(),
        '旧库存在孤立消息',
      );
      check(
        !conn
          .prepare(
            `SELECT 1 FROM page_agent_runs r LEFT JOIN agent_conversations c ON c.id=r.conversation_id AND c.page_id=r.page_id AND c.project_id=r.project_id LEFT JOIN agent_messages m ON m.id=r.user_message_id AND m.conversation_id=c.id WHERE m.id IS NULL LIMIT 1`,
          )
          .get(),
        '页面运行与对话消息关联不一致',
      );
      await replay(sqliteProjectAgentRepository(db), runs);
      check(
        conn.prepare('PRAGMA main.integrity_check').get()?.integrity_check === 'ok',
        'SQLite 完整性检查失败',
      );
      conn.exec(
        'DETACH DATABASE legacy; PRAGMA wal_checkpoint(TRUNCATE); PRAGMA main.journal_mode=DELETE',
      );
      summarize(runs);
    } finally {
      db.close();
    }
    // Publish only after all writes and validation succeed. link never overwrites an existing file.
    if (output) {
      chmodSync(target, 0o600);
      linkSync(target, output);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const mysql = async (target?: string) => {
  const uri = process.env.ORIGAMIX_WEB_MYSQL_URL;
  if (!uri) throw new Error('请设置 ORIGAMIX_WEB_MYSQL_URL');
  const url = new URL(uri);
  const source = url.pathname.slice(1);
  check(
    url.protocol === 'mysql:' && /^[a-zA-Z0-9_]+$/.test(source) && !url.search,
    '请使用不含查询参数的 MySQL 数据库地址',
  );
  if (target)
    check(
      /^[a-zA-Z0-9_]{1,64}$/.test(target) && target.toLowerCase() !== source.toLowerCase(),
      '目标应为同一实例上的新库名',
    );
  const conn = await createConnection({ uri, charset: 'utf8mb4' });
  try {
    const [names] = await conn.query<RowDataPacket[]>(
      'SELECT TABLE_NAME AS name FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE()',
    );
    validateTables(
      names.map((x) => x.name),
      true,
    );
    const [versions] = await conn.query<RowDataPacket[]>('SELECT version FROM version WHERE id=1');
    check(versions[0]?.version === 1, '源库版本不是 v1');
    const [rows] = await conn.query<RowDataPacket[]>(order);
    const runs = readRuns(rows);
    summarize(runs);
    if (!target) return;
    await conn.query('CREATE DATABASE ' + quote(target) + ' CHARACTER SET utf8mb4');
    url.pathname = '/' + target;
    const pool = await openWebDatabase(url.href);
    try {
      const client = await pool.getConnection();
      try {
        await webQueries(client).transaction(async (tx) => {
          const [current] = await client.query<RowDataPacket[]>(
            order.replace(
              'FROM project_agent_runs',
              'FROM ' + quote(source) + '.project_agent_runs',
            ),
          );
          check(isDeepStrictEqual(readRuns(current), runs), '预检后源库有变更，请停止服务再迁移');
          for (const name of tablesFor(true)) {
            const from = quote(source) + '.' + quote(name),
              dest = quote(rename[name] ?? name);
            const [fields] = await client.query<RowDataPacket[]>('SHOW COLUMNS FROM ' + from);
            const columns = fields.map((r) => quote(r.Field)).join(',');
            await client.query(
              'INSERT INTO ' + dest + ' (' + columns + ') SELECT ' + columns + ' FROM ' + from,
            );
            const [counts] = await client.query<RowDataPacket[]>(
              'SELECT (SELECT count(*) FROM ' +
                from +
                ') AS beforeCount,(SELECT count(*) FROM ' +
                dest +
                ') AS afterCount',
            );
            check(counts[0].beforeCount === counts[0].afterCount, '行数不一致 ' + name);
            console.log(dest, counts[0].afterCount);
          }
          await replay(mysqlProjectAgentRepository(tx), runs);
        });
      } finally {
        client.release();
      }
    } finally {
      await pool.end();
    }
  } finally {
    await conn.end();
  }
};

const main = async () => {
  const { values: v } = parseArgs({
    options: {
      sqlite: { type: 'string' },
      mysql: { type: 'boolean' },
      out: { type: 'string' },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  const help =
    'pnpm db:migrate --sqlite <旧库路径> [--dry-run | --out <新文件路径>]\npnpm db:migrate --mysql [--dry-run | --out <新库名>]';
  if (v.help) {
    console.log(help);
    return;
  }
  check(Boolean(v.sqlite) !== Boolean(v.mysql) && !(v.out && v['dry-run']) && v.out !== '', help);
  if (v.sqlite) await sqlite(resolve(v.sqlite), v.out ? resolve(v.out) : undefined);
  else await mysql(v.out);
  console.log(v.out ? '迁移校验通过，目标为 ' + v.out : '预检通过，未生成目标库');
};
main().catch((error: unknown) => {
  const code = error instanceof Error && 'code' in error ? String(error.code) : undefined;
  console.error(
    '迁移未完成，源库未替换。',
    code ?? (error instanceof Error ? error.message : '未知错误'),
  );
  process.exitCode = 1;
});
