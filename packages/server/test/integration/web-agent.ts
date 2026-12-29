import { withActor, actorKey } from '../../src/actor';
import { webAgentUsage } from '../../src/agent/usage/agent-usage-repository';
import { and, eq } from 'drizzle-orm';
import {
  webAgentRuns,
  webSchemaRecords,
  extensionVersions,
  webProjects,
  webModelSettings,
  modelProviderConfig,
} from '../../src/database/mysql-schema';
import assert from 'node:assert/strict';
import { deferred } from '../helpers/deferred';
import type {
  AgentDailyUsage,
  AgentPageUsage,
  AgentRun,
  CreateAgentRunRequest,
  ModelSettings,
  ProjectAgentRun,
  SchemaOperation,
} from '@origamix/shared';
import type { AgentEngine } from '../../src/agent/model/agent-engine';
import { createProjectAgentService } from '../../src/agent/project/project-agent-service';
import { mysqlProjectAgentRepository } from '../../src/agent/project/persistence/mysql-project-agent-repository';
import { WebAgentRunRepository } from '../../src/agent/persistence/web-agent-repository';
import { DEFAULT_AGENT_RUN_BUDGET } from '../../src/agent/model/run-budget';
import { AgentRunService } from '../../src/agent/page/run-service';
import { hashOperations } from '../../src/agent/tools/operation-digest';
import { WebConversationService } from '../../src/conversations/web-conversation-service';
import { projectPolicyTransaction } from '../../src/projects/web/web-project-repository';
import { inWebTransaction, openWebDatabase, webQueries } from '../../src/database/mysql-web';
import { mysqlModelRepository } from '../../src/settings/model/repository';
import { startWebServer } from '../../src/hosts/web/web-server';
import { WebProjectService } from '../../src/projects/web/web-project-service';
import { applyWorkingSchemaOperations } from '../../src/schema/schema-service';

const mysqlUrl = process.env.ORIGAMIX_TEST_MYSQL_URL;
if (!mysqlUrl) throw new Error('Set ORIGAMIX_TEST_MYSQL_URL to a disposable database');
const headers = {
  Authorization: 'Bearer web-agent-test-token',
  'X-Origamix-Service': 'web-agent-test-instance',
  'Content-Type': 'application/json',
};
const startInput = {
  mysqlUrl,
  auth: { token: 'web-agent-test-token', serviceInstanceId: 'web-agent-test-instance' },
  model: { encryptionKey: Buffer.alloc(32, 42).toString('base64') },
};
let rootElementId: string;
const operation = (height: number): SchemaOperation => ({
  operation: 'updateElementProps',
  elementId: rootElementId,
  set: { height },
});
let calls = 0;
const entered = deferred();
const proceed = deferred();
const engine: AgentEngine = {
  run: async (request) => {
    calls++;
    if (calls === 1) {
      entered.resolve();
      await proceed.promise;
    }
    const usage = { inputTokens: 2, outputTokens: 3, totalTokens: 5 };
    request.budget?.beforeRequest(2, 128_000, 16_000);
    await request.onEvent?.({
      type: 'model_usage',
      metrics: {
        estimatedInputTokens: 5,
        inputBytes: 0,
        systemBytes: 0,
        toolDefinitionBytes: 0,
        userBytes: 0,
        assistantBytes: 0,
        toolResultBytes: 0,
        inputTokens: 2,
        outputTokens: 3,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        inputUsageEstimated: false,
        outputUsageEstimated: false,
        durationMs: 0,
        toolCalls: 1,
        repeatedToolCalls: 0,
      },
    });
    request.budget?.recordUsage(usage);
    const tool = request.tools?.find(({ name }) => name === 'complete_page_run');
    assert.ok(tool);
    const input = { outcome: 'apply_changes', operations: [operation(64)], response: '已修改页面' };
    const event = { toolCallId: 'test-terminal', toolName: tool.name };
    await request.onEvent?.({ type: 'tool_start', ...event, input });
    try {
      const result = await tool.execute(input, request.signal ?? new AbortController().signal);
      await request.onEvent?.({ type: 'tool_end', ...event, result, isError: false });
    } catch (result) {
      await request.onEvent?.({ type: 'tool_end', ...event, result, isError: true });
    }
    return {
      text: '',
      budgetTracked: true,
      usage: { inputTokens: 2, outputTokens: 3, totalTokens: 5 },
    };
  },
};

type Working = {
  workingVersion: number;
  workingHash: string;
  revisionId: string;
  schema: {
    layout: { root: string };
    elements: Record<string, { props: { height?: number } }>;
  };
};
let host: Awaited<ReturnType<typeof startWebServer>> | undefined;
let seedPool: Awaited<ReturnType<typeof openWebDatabase>> | undefined;
let projectId: string | undefined;
let wroteModelSettings = false;

const post = async <T>(pathname: string, body: object, status = 200): Promise<T> => {
  const response = await fetch(`http://127.0.0.1:${host!.port}/api/v1${pathname}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const result = await response.json();
  assert.equal(response.status, status, JSON.stringify(result));
  return result.data as T;
};

const events = async (runId: string) => {
  const response = await fetch(
    `http://127.0.0.1:${host!.port}/api/v1/projects/${projectId}/agent/runs/${runId}/events`,
    {
      headers,
      signal: AbortSignal.timeout(8000),
    },
  );
  assert.equal(response.status, 200);
  return response.text();
};

try {
  host = await startWebServer({ ...startInput, agentEngine: engine });
  seedPool = await openWebDatabase(mysqlUrl);
  const modelSettings = mysqlModelRepository(seedPool, 'development');
  assert.deepEqual(
    await modelSettings.get(),
    { selection: undefined, configs: [] },
    'Use a test database without model settings',
  );
  const model = { provider: 'deepseek', model: 'deepseek-v4-pro' };
  const apiKey = 'fake-integration-model-api-key';
  wroteModelSettings = true;
  assert.deepEqual(await post('/settings/model/save', { ...model, apiKey }), { hasApiKey: true });
  const [stored] = (await modelSettings.get()).configs;
  assert.ok(stored?.encryptedApiKey);
  assert.ok(!stored.encryptedApiKey.includes(apiKey));
  const code = `agent-test-${Date.now()}`;
  const project = await post<{ id: string }>(
    '/projects/create',
    {
      name: 'MySQL Agent test',
      code,
      pageDirectory: 'pages',
      layoutEnabled: true,
    },
    201,
  );
  projectId = project.id;
  const page = await post<{ id: string }>(
    '/pages/create',
    { projectId, name: 'Home', slug: 'home' },
    201,
  );
  const scope = { projectId, pageId: page.id };
  const listed = await post<{ id: string; navigation?: { layoutEnabled: boolean } }[]>(
    '/projects/list',
    {},
  );
  assert.equal(listed.find(({ id }) => id === project.id)?.navigation?.layoutEnabled, true);
  const working = () => post<Working>('/pages/working-state/get', scope);
  const draft = await working();
  rootElementId = draft.schema.layout.root;
  const request = (clientRequestId: string, baseWorkingVersion: number): CreateAgentRunRequest => ({
    version: '1',
    ...scope,
    clientRequestId,
    baseWorkingVersion,
    content: { version: '1', blocks: [{ type: 'text', text: '修改容器高度' }] },
  });

  const stale = await post<{ runId: string }>(
    '/agent/runs/create',
    request('canvas-wins', draft.workingVersion),
    202,
  );
  await Promise.race([
    entered.promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Agent did not reach the model')), 5000).unref(),
    ),
  ]);
  const canvas = await post<Working>('/pages/working-operations/apply', {
    ...scope,
    baseWorkingVersion: draft.workingVersion,
    operations: [operation(48)],
  });
  proceed.resolve();
  assert.match(await events(stale.runId), /WORKING_VERSION_CONFLICT/);
  assert.equal((await working()).workingHash, canvas.workingHash);
  await post('/agent/runs/create', request('stale-admission', draft.workingVersion), 409);

  const submission = request('agent-wins', canvas.workingVersion);
  const completed = await post<{ runId: string; conversationId: string }>(
    '/agent/runs/create',
    submission,
    202,
  );
  assert.match(await events(completed.runId), /event: run\.completed/);
  const [saved] = await webQueries(seedPool)
    .select({ document: webAgentRuns.document })
    .from(webAgentRuns)
    .where(eq(webAgentRuns.id, completed.runId));
  const details = saved!.document as {
    modelRef: string;
    modelTurns: { requestIndex: number; modelRef: string; inputTokens: number }[];
  };
  assert.equal(details.modelTurns.length, 1);
  assert.equal(details.modelTurns[0]?.requestIndex, 1);
  assert.equal(details.modelTurns[0]?.modelRef, details.modelRef);
  assert.equal(details.modelTurns[0]?.inputTokens, 2);
  const applied = await working();
  assert.equal(applied.workingVersion, canvas.workingVersion + 1);
  const projectLock = await seedPool.getConnection();
  const agentActivity = await (async () => {
    try {
      await projectLock.beginTransaction();
      await webQueries(projectLock)
        .select({ id: webProjects.id })
        .from(webProjects)
        .where(eq(webProjects.id, projectId))
        .for('update');
      return await post('/agent/pages/activity', scope);
    } finally {
      await projectLock.rollback();
      projectLock.release();
    }
  })();
  await post('/agent/pages/activity', { ...scope, projectId: 'project_other' }, 404);
  assert.deepEqual(agentActivity, {
    version: '1',
    activeRun: null,
    committedWorkingVersion: applied.workingVersion,
    collaboratorActive: false,
    sharedWorkingVersion: applied.workingVersion,
  });
  assert.equal(applied.revisionId, draft.revisionId);
  assert.equal(applied.schema.elements[rootElementId].props.height, 64);
  await post(
    '/pages/working-operations/apply',
    {
      ...scope,
      baseWorkingVersion: canvas.workingVersion,
      operations: [operation(72)],
    },
    409,
  );
  const duplicate = await post<{ runId: string }>('/agent/runs/create', submission, 202);
  assert.equal(duplicate.runId, completed.runId);
  assert.equal(calls, 2);

  // Seed the exact loss-of-process window: the MySQL transaction has committed Working + receipt,
  // while the Run has not yet recorded its result. No model or tool runs during recovery.
  const projects = new WebProjectService(seedPool);
  const runs = new WebAgentRunRepository(seedPool);
  const conversations = new WebConversationService(seedPool, projects, runs);
  const pool = seedPool;
  const otherMember = { subject: 'colleague', workspaceId: 'default' };
  const otherSpace = { subject: 'self-hosted', workspaceId: 'second' };
  await withActor(otherSpace, async () => {
    assert.ok(!(await projects.listProjects()).some((row) => row.id === project.id));
    assert.equal(await projects.agentProjects.hasPage(project.id, page.id), false);
    await assert.rejects(projects.getSettings(project.id), /项目不存在/);
    const input = { name: 'Second', code, pageDirectory: 'pages' };
    const second = await projects.createDatabaseProject(input);
    try {
      await assert.rejects(projects.createDatabaseProject(input), /项目标识已存在/);
      assert.ok((await projects.listProjects()).some((row) => row.id === second.id));
      const healthy = await projects.createDatabaseProject({ ...input, code: 'healthy-project' });
      const db = webQueries(pool);
      const [original] = await db.select().from(webProjects).where(eq(webProjects.id, second.id));
      assert.ok(original);
      try {
        await db
          .update(webProjects)
          .set({ configuration: {} })
          .where(eq(webProjects.id, second.id));
        const listed = await projects.listProjects();
        assert.ok(listed.some((row) => row.id === healthy.id && 'navigation' in row));
        assert.deepEqual(listed.find((row) => row.id === second.id)?.pages, []);
        await assert.rejects(projects.getSettings(second.id), /配置无效/);
        assert.deepEqual(await new WebProjectService(pool, () => false).listProjects(), []);
      } finally {
        await db
          .update(webProjects)
          .set({ configuration: original.configuration })
          .where(eq(webProjects.id, second.id));
        await projects.deleteProject(healthy.id);
      }
    } finally {
      await projects.deleteProject(second.id);
    }
  });
  await withActor(otherMember, async () => {
    assert.equal(await runs.get(completed.runId), undefined);
    assert.deepEqual(await conversations.list(project.id, page.id), []);
    assert.deepEqual(await webAgentUsage(pool).list(scope), []);
    assert.deepEqual(await mysqlModelRepository(pool, 'development').get(), {
      selection: undefined,
      configs: [],
    });
    const restricted = new WebProjectService(
      pool,
      ({ action, project: resource }) => resource.createdBy === 'self-hosted' && action === 'read',
    );
    const ref = restricted.resolveSchemaPage(project.id, page.id);
    await assert.rejects(
      applyWorkingSchemaOperations(ref, {
        baseWorkingVersion: applied.workingVersion,
        operations: [operation(78)],
      }),
      /无权修改项目/,
    );
    const hidden = new WebProjectService(pool, () => false);
    assert.deepEqual(await hidden.listProjects(), []);
    await assert.rejects(hidden.renameProject(project.id, 'Denied'), /项目不存在/);
  });
  assert.equal((await working()).workingHash, applied.workingHash);
  const records = await webQueries(pool)
    .select({ kind: webSchemaRecords.kind, author: webSchemaRecords.updatedBy })
    .from(webSchemaRecords)
    .where(eq(webSchemaRecords.pageId, page.id));
  for (const kind of ['working', 'revision'])
    assert.ok(records.some((row) => row.kind === kind && row.author === 'self-hosted'));
  const runService = new AgentRunService(runs);
  const admission = {
    modelRef: 'deepseek-flash',
    runKind: 'page_assistant' as const,
    budget: DEFAULT_AGENT_RUN_BUDGET,
    promptVersion: '1',
    policyVersion: '1',
    toolsetVersion: '1',
    materialManifestVersion: 'official-antd@1.0.0',
  };
  const interrupted = await conversations.startRun({
    ...request('commit-before-crash', applied.workingVersion),
    ...admission,
  });
  const runId = interrupted.run.id;
  await runService.transition(runId, 'preparing');
  await runService.transition(runId, 'reasoning');
  const operations = [operation(96)];
  const operationDigest = hashOperations(operations);
  await runService.transition(runId, 'deciding', {
    operationCount: 1,
    operationDigest,
    outcomeJson: { outcome: 'apply_changes', operations, response: '已保留提交' },
  });
  await runService.transition(runId, 'validating');
  const commit = await applyWorkingSchemaOperations(
    projects.resolveSchemaPage(projectId, page.id),
    {
      baseWorkingVersion: applied.workingVersion,
      operations,
    },
    { agentCommit: { runId, projectId, operationDigest } },
  );
  const newer = await post<Working>('/pages/working-operations/apply', {
    ...scope,
    baseWorkingVersion: commit.workingVersion,
    operations: [operation(128)],
  });
  const otherPage = await post<{ id: string }>(
    '/pages/create',
    { projectId, name: 'Queued', slug: 'queued' },
    201,
  );
  const other = await post<Working>('/pages/working-state/get', {
    projectId,
    pageId: otherPage.id,
  });
  const uncommitted = await conversations.startRun({
    ...request('queued-before-crash', other.workingVersion),
    pageId: otherPage.id,
    ...admission,
  });

  const projectRuns = mysqlProjectAgentRepository(seedPool, projects);
  const startedAt = new Date().toISOString();
  const retainedProjectRun: ProjectAgentRun = {
    runId: 'project-test-before-crash',
    projectId,
    conversationId: 'project-test-before-crash',
    message: '检查首页',
    status: 'running',
    steps: [],
    createdAt: startedAt,
    updatedAt: startedAt,
  };
  await projectRuns.insert(retainedProjectRun);
  await withActor(otherMember, async () => {
    assert.equal(await projectRuns.get(project.id, retainedProjectRun.runId), undefined);
    await projectRuns.insert({ ...retainedProjectRun, message: '私有会话' });
  });
  await host.close();
  host = undefined;
  host = await startWebServer({ ...startInput, agentEngine: engine });
  const projectStatus = await post<ProjectAgentRun>('/projects/agent/runs/get', {
    projectId,
    runId: retainedProjectRun.runId,
  });
  assert.equal(projectStatus.status, 'interrupted');
  assert.equal(projectStatus.message, retainedProjectRun.message);
  await withActor(otherMember, async () => {
    const recovered = await projectRuns.get(project.id, retainedProjectRun.runId);
    assert.equal(recovered?.status, 'interrupted');
    assert.equal(recovered?.message, '私有会话');
  });
  const resumeInput = {
    projectId,
    runId: projectStatus.runId,
    submissionId: 'project-test-resume',
    message: '继续检查首页',
  };
  const resumedAnswer = deferred<{ text: string }>();
  const projectAgent = createProjectAgentService({
    repository: projectRuns,
    authorize: async (id) => assert.equal(id, projectId),
    answer: () => resumedAnswer.promise,
  });
  try {
    const resumed = await projectAgent.resume(resumeInput);
    assert.equal(resumed.status, 'running');
    assert.deepEqual(await projectAgent.resume(resumeInput), resumed);
    assert.equal(
      await projectRuns.finish({ ...retainedProjectRun, status: 'failed' }, retainedProjectRun),
      false,
    );
    assert.equal(
      (await projectAgent.getRun(projectId, resumed.runId)).resumeRequests?.[0]?.id,
      resumeInput.submissionId,
    );
    resumedAnswer.resolve({ text: '首页已检查' });
    for (let attempt = 0; attempt < 30; attempt++) {
      if ((await projectAgent.getRun(projectId, resumed.runId)).status === 'completed') break;
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
    }
    assert.equal((await projectAgent.getRun(projectId, resumed.runId)).status, 'completed');
    assert.deepEqual(await projectAgent.listConversations(projectId), [
      {
        id: resumed.conversationId,
        title: retainedProjectRun.message,
        updatedAt: (await projectAgent.getRun(projectId, resumed.runId)).updatedAt,
      },
    ]);
  } finally {
    resumedAnswer.resolve({ text: '首页已检查' });
    await projectAgent.shutdown();
  }
  const settings = await post<{ settings: ModelSettings }>('/settings/model/get', {});
  assert.deepEqual(settings.settings, { ...model, hasApiKey: true });
  assert.ok(!JSON.stringify(settings).includes(apiKey));
  assert.ok(!JSON.stringify(settings).includes(stored.encryptedApiKey));
  const recovered = await post<{ run: AgentRun }>('/agent/runs/get', { projectId, runId });
  assert.equal(recovered.run.status, 'completed');
  assert.equal(recovered.run.resultWorkingVersion, commit.workingVersion);
  assert.equal(recovered.run.resultWorkingHash, commit.workingHash);
  assert.equal((await working()).workingHash, newer.workingHash);
  // A failed model call still used tokens, while the duplicate submission and
  // startup recovery do not generate any additional provider usage.
  const usage = await post<AgentPageUsage>('/agent/usage/page', {
    ...scope,
    timeZone: 'Asia/Shanghai',
  });
  assert.deepEqual(usage.total, { inputTokens: 4, outputTokens: 6, incompleteRuns: 0 });
  const daily = await post<AgentDailyUsage>('/agent/usage/daily', {
    days: 7,
    scope,
    timeZone: 'Asia/Shanghai',
  });
  assert.equal(daily.days.length, 7);
  assert.deepEqual(daily.today, usage.today);
  assert.deepEqual(daily.projects[0]?.pages[0], {
    ...scope,
    name: 'Home',
    ...usage.total,
  });
  const unsettled = await post<{ run: AgentRun }>('/agent/runs/get', {
    projectId,
    runId: uncommitted.run.id,
  });
  assert.equal(unsettled.run.status, 'interrupted');
  const history = await post<{ messages: { runId: string; role: string }[] }>(
    '/agent/messages/list',
    {
      ...scope,
      conversationId: interrupted.conversation.id,
    },
  );
  assert.equal(
    history.messages.filter((message) => message.role === 'assistant' && message.runId === runId)
      .length,
    1,
  );
  assert.equal(calls, 2);
  // Use a unique fixture so cleanup never targets a pre-existing extension.
  const name = 'test_' + Date.now();
  const table = 'ext_' + name;
  const extension = {
    name,
    version: 1,
    tables: [table],
    initialize: async (connection: import('mysql2/promise').PoolConnection) => {
      await connection.query(
        'CREATE TABLE ' + table + ' (id INT PRIMARY KEY, permission VARCHAR(20)) ENGINE=InnoDB',
      );
    },
  };
  await (await openWebDatabase(mysqlUrl, [extension])).end();
  try {
    await (await openWebDatabase(mysqlUrl, [extension])).end();
    await inWebTransaction(pool, async (connection) => {
      await connection.query('INSERT INTO ' + table + ' (id, permission) VALUES (1, ?)', ['read']);
      const access = projectPolicyTransaction(connection);
      assert.equal(await access.readForShare(table, 'permission', { id: '1' }), 'read');
      assert.equal(
        await access.readForShare(table, 'permission', { id: '1', permission: 'write' }),
        undefined,
      );
      await assert.rejects(
        access.readForShare(table, 'permission', {}),
        /Invalid extension lookup/,
      );
      await assert.rejects(
        access.readForShare('projects', 'permission', { id: '1' }),
        /Invalid extension lookup/,
      );
    });
    await assert.rejects(openWebDatabase(mysqlUrl, [{ ...extension, version: 2 }]), /扩展版本/);
    await pool.query('ALTER TABLE ' + table + ' ADD COLUMN drift INT');
    await assert.rejects(openWebDatabase(mysqlUrl, [extension]), /扩展版本/);
  } finally {
    await pool.query('DROP TABLE ' + table);
    await webQueries(pool).delete(extensionVersions).where(eq(extensionVersions.name, name));
  }
  console.info(
    'MySQL Agent integration passed: stale-write rejection, durable conversation, receipt recovery and no replay.',
  );
} finally {
  proceed.resolve();
  try {
    if (host && projectId) await post('/projects/delete', { projectId });
  } finally {
    try {
      await host?.close();
      if (wroteModelSettings && seedPool) {
        await webQueries(seedPool)
          .delete(webModelSettings)
          .where(
            and(
              eq(webModelSettings.actorKey, actorKey()),
              eq(webModelSettings.scope, 'development'),
            ),
          );
        await webQueries(seedPool)
          .delete(modelProviderConfig)
          .where(
            and(
              eq(modelProviderConfig.actorKey, actorKey()),
              eq(modelProviderConfig.scope, 'development'),
            ),
          );
      }
    } finally {
      await seedPool?.end();
    }
  }
}
