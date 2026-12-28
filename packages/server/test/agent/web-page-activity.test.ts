import { DatabaseSync } from 'node:sqlite';
import type { Pool } from 'mysql2/promise';
import { it, expect } from 'vitest';
import { withActor } from '@/actor';
import { WebAgentRunRepository } from '@/agent/persistence/web-agent-repository';

it('shares only page occupancy and the durable Working version across actors', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.function('json_unquote', (value) => value);
    db.exec(`CREATE TABLE schema_records(project_id TEXT,page_id TEXT,kind TEXT,record_id TEXT,document TEXT);
      CREATE TABLE page_agent_runs(actor_key TEXT,project_id TEXT,page_id TEXT,id TEXT,status TEXT,document TEXT);
      INSERT INTO schema_records VALUES ('p','a','working','','{"workingVersion":7}');
      INSERT INTO page_agent_runs VALUES ('team/alice','p','a','run_private','reasoning','{"conversationId":"conversation_private"}'),
       ('team/bob','p','a','run_old','completed','{"resultWorkingVersion":3}'),
       ('team/alice','p','a','run_previous','completed','{"resultWorkingVersion":6}');`);
    const repository = new WebAgentRunRepository({
      query: async ({ sql }: { sql: string }, values: string[]) => {
        const statement = db.prepare(sql);
        statement.setReturnArrays(true);
        return [statement.all(...values)];
      },
    } as unknown as Pool);
    const read = (subject: string, page = 'a') =>
      withActor({ subject, workspaceId: 'team' }, () => repository.pageActivity('p', page));
    expect(await read('bob')).toEqual({
      activeRun: null,
      collaboratorActive: true,
      committedWorkingVersion: 3,
      sharedWorkingVersion: 7,
    });
    expect(await read('alice')).toMatchObject({
      activeRun: { runId: 'run_private', conversationId: 'conversation_private' },
      collaboratorActive: false,
      committedWorkingVersion: 6,
    });
    expect((await read('bob', 'b')).collaboratorActive).toBe(false);
    db.exec("UPDATE page_agent_runs SET status='completed' WHERE id='run_private'");
    expect((await read('bob')).collaboratorActive).toBe(false);
  } finally {
    db.close();
  }
});
