import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { ApplicationDatabase } from '@/database/database';
import { assertSchemaSafety, DATABASE_VERSION, schemaSql } from '@/database/initialize';

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

describe('ApplicationDatabase', () => {
  it('upgrades only intact v1 databases and retains existing settings', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'origamix-turns-'));
    directories.push(directory);
    for (const damaged of [true, false]) {
      const path = join(directory, String(damaged));
      const old = new DatabaseSync(path);
      old.exec(schemaSql);
      old.exec(
        "ALTER TABLE page_agent_runs DROP COLUMN model_turns_json; PRAGMA user_version=1; INSERT INTO model_settings(scope,provider,model,updated_at) VALUES('local','deepseek','deepseek-flash','test')",
      );
      if (damaged) old.exec('DROP INDEX idx_agent_runs_client_request');
      old.close();
      if (damaged) expect(() => new ApplicationDatabase(path)).toThrow();
      else new ApplicationDatabase(path).close();
      const read = new DatabaseSync(path);
      expect(read.prepare('PRAGMA user_version').get()).toMatchObject({
        user_version: damaged ? 1 : 2,
      });
      expect(read.prepare('SELECT model FROM model_settings').get()).toMatchObject({
        model: 'deepseek-flash',
      });
      read.close();
    }
  });

  it('creates the initial schema', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'origamix-db-'));
    directories.push(directory);
    const path = join(directory, 'origamix.db');
    const database = new ApplicationDatabase(path);
    const tables = database.connection
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all() as Array<{ name: string }>;
    expect(tables.map(({ name }) => name)).toEqual(
      expect.arrayContaining([
        'projects',
        'pages',
        'agent_conversations',
        'agent_messages',
        'page_agent_runs',
      ]),
    );
    expect(database.connection.prepare('PRAGMA user_version').get()).toEqual({
      user_version: DATABASE_VERSION,
    });
    database.close();
  });

  it('contains no foreign keys in generated current-schema SQL or the database', async () => {
    expect(() => assertSchemaSafety(schemaSql)).not.toThrow();
    expect(() =>
      assertSchemaSafety('CREATE TABLE child (parent_id TEXT REFERENCES parents(id))'),
    ).toThrow('外键');
    const directory = await mkdtemp(join(tmpdir(), 'origamix-db-fk-'));
    directories.push(directory);
    const database = new ApplicationDatabase(join(directory, 'origamix.db'));
    const tables = database.connection
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all() as Array<{ name: string }>;
    for (const { name } of tables)
      expect(database.connection.prepare(`PRAGMA foreign_key_list(${name})`).all()).toEqual([]);
    database.close();
  });

  it('rejects a current database missing the Agent request deduplication constraint', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'origamix-db-index-'));
    directories.push(directory);
    const path = join(directory, 'origamix.db');
    const database = new ApplicationDatabase(path);
    database.connection.exec('DROP INDEX idx_agent_runs_client_request');
    database.close();

    expect(() => new ApplicationDatabase(path)).toThrow('唯一索引');
    const preserved = new DatabaseSync(path);
    try {
      expect(preserved.prepare('PRAGMA user_version').get()).toEqual({
        user_version: DATABASE_VERSION,
      });
      expect(
        preserved
          .prepare("SELECT name FROM sqlite_schema WHERE name = 'idx_agent_runs_client_request'")
          .get(),
      ).toBeUndefined();
    } finally {
      preserved.close();
    }
  });

  it('rejects a database with an unsupported version without modifying its records', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'origamix-db-invalid-version-'));
    directories.push(directory);
    const path = join(directory, 'origamix.db');
    const current = new ApplicationDatabase(path);
    current.connection.exec(
      "INSERT INTO projects VALUES (1, 'project_test', '/temporary', 'Keep me', 0, '2026-10-24', '2026-10-24')",
    );
    const unsupportedVersion = DATABASE_VERSION + 1;
    current.connection.exec(`PRAGMA user_version = ${unsupportedVersion}`);
    current.close();
    expect(() => new ApplicationDatabase(path)).toThrow('版本不受');
    const preserved = new DatabaseSync(path);
    try {
      expect(preserved.prepare('SELECT name FROM projects').get()).toEqual({ name: 'Keep me' });
      expect(preserved.prepare('PRAGMA user_version').get()).toEqual({
        user_version: unsupportedVersion,
      });
    } finally {
      preserved.close();
    }
  });
});
