import { patientInstallation } from '../fixtures/api-center/delivery';
import { patientApi } from '../fixtures/patients';
import { eq, and, sql } from 'drizzle-orm';
import {
  projects as projectTable,
  conversations as threads,
  messages as posts,
  projectAgentSteps as steps,
  projectAgentRuns,
} from '@/database/schema';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it, vi } from 'vitest';
import { deferred } from '../helpers/deferred';
import { ApplicationDatabase } from '@/database/database';
import { sqliteProjectAgentRepository } from '@/agent/project/persistence/sqlite-project-agent-repository';
import { createProjectAgentService } from '@/agent/project/project-agent-service';

import { fileURLToPath } from 'node:url';
import type { AgentEngine } from '@/agent/model/agent-engine';
import { AgentRunRepository } from '@/agent/persistence/run-repository';
import { createPageAgentRuntime } from '@/agent/page/page-agent-runtime';
import { ConversationRepository } from '@/conversations/conversation-repository';
import { ConversationService } from '@/conversations/conversation-service';
import { RuntimeDiagnosticService } from '@/diagnostics/diagnostic-service';
import { RuntimeDiagnosticCache } from '@/diagnostics/diagnostic-cache';
import { ProjectRepository } from '@/projects/desktop/project-repository';
import { ProjectService } from '@/projects/desktop/project-service';
import { conflict } from '@/errors';
import {
  applyWorkingSchemaOperations,
  fileSchemaPageResolver,
  getWorkingSchemaState,
  saveWorkingRevision,
} from '@/schema/schema-service';
import { createProjectAgent } from '@/agent/project/planning/project-agent';
import { createProjectAgentTools } from '@/agent/project/steps/project-agent-tools';
import { DEFAULT_AGENT_RUN_BUDGET } from '@/agent/model/run-budget';

const seedProject = (db: ApplicationDatabase) => {
  db.orm
    .insert(projectTable)
    .values({
      projectId: 'project_test',
      path: '/test',
      name: 'Test',
      createdAt: '2026-01-01',
      lastOpenedAt: '2026-01-01',
    })
    .run();
};

it('settles a project deadline as a failure and releases the project for the next request', async () => {
  const db = new ApplicationDatabase(':memory:');
  seedProject(db);
  vi.useFakeTimers();
  try {
    const service = createProjectAgentService({
      repository: sqliteProjectAgentRepository(db),
      authorize: async () => undefined,
      answer: async (_request, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        }),
    });
    const projectId = 'project_test';
    const first = await service.start({
      projectId,
      clientRequestId: 'deadline',
      message: '创建列表',
    });
    const install = vi.fn(async () => {});
    await expect(service.withIdleProject(projectId, install)).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(install).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(90 * 60_000);
    await service.withIdleProject(projectId, install);
    expect(install).toHaveBeenCalledTimes(1);
    await expect(service.getRun(projectId, first.runId)).resolves.toMatchObject({
      status: 'failed',
      error: expect.stringContaining('90 分钟'),
    });
    await service.start({ projectId, clientRequestId: 'next_request', message: '查看页面' });
    await service.shutdown();
  } finally {
    vi.useRealTimers();
    db.close();
  }
});

it('deduplicates a retained request, isolates project conversations, and recovers an interrupted run', async ({
  onTestFinished,
}) => {
  const directory = await mkdtemp(join(tmpdir(), 'origamix-project-chat-'));
  const path = join(directory, 'app.db');
  let database = new ApplicationDatabase(path);
  seedProject(database);
  onTestFinished(async () => {
    database.close();
    await rm(directory, { recursive: true });
  });
  const authorize = async () => undefined;
  let resolveAnswer: (result: { text: string }) => void = () => {};
  const response = new Promise<{ text: string }>((resolve) => {
    resolveAnswer = resolve;
  });
  const answer = vi.fn().mockReturnValue(response);
  const projectId = 'project_test';
  const repository = sqliteProjectAgentRepository(database);
  const service = createProjectAgentService({ repository, authorize, answer });
  const body = { projectId, clientRequestId: 'test_run', message: '列出项目页面' };
  const first = await service.start(body);
  await expect(service.start(body)).resolves.toEqual(first);
  await expect(service.start({ ...body, message: '换一个问题' })).rejects.toMatchObject({
    statusCode: 409,
  });
  await expect(
    service.getConversation('project_other', first.conversationId),
  ).rejects.toMatchObject({
    statusCode: 404,
  });
  await expect(service.getRun('project_other', first.runId)).rejects.toMatchObject({
    statusCode: 404,
  });
  await expect(
    service.start({
      ...body,
      projectId: 'project_other',
      clientRequestId: 'other',
      conversationId: first.conversationId,
    }),
  ).rejects.toMatchObject({ statusCode: 404 });
  expect(answer).toHaveBeenCalledOnce();

  resolveAnswer({ text: '项目有一个页面' });
  await expect
    .poll(async () => (await service.getRun(projectId, first.runId)).status)
    .toBe('completed');
  await repository.insert({
    ...first,
    runId: 'interrupted_run',
    createdAt: '2026-12-09T00:00:00.000Z',
  });
  database.close();

  database = new ApplicationDatabase(path);
  const reopened = sqliteProjectAgentRepository(database);
  const restarted = createProjectAgentService({
    repository: reopened,
    authorize,
    answer,
  });
  await restarted.recover();
  await expect(restarted.getRun(projectId, 'interrupted_run')).resolves.toMatchObject({
    status: 'interrupted',
  });
  await expect(restarted.getRun(projectId, first.runId)).resolves.toMatchObject({
    status: 'completed',
    result: { text: '项目有一个页面' },
  });
  expect(answer).toHaveBeenCalledOnce();
  await expect(restarted.listConversations(projectId)).resolves.toEqual([
    { id: first.conversationId, title: first.message, updatedAt: expect.any(String) },
  ]);

  // A resumed older Run can tie another conversation's timestamp. Cursors must
  // neither drop a tied entry nor expose Runs from a different conversation.
  const settled = await restarted.getRun(projectId, first.runId);
  const updatedAt = '2099-01-01T00:00:00.000Z';
  await reopened.insert({ ...settled, runId: 'z_run', updatedAt });
  await reopened.insert({ ...settled, runId: 'other_run', conversationId: 'other', updatedAt });
  const [latest] = await restarted.listConversations(projectId, { limit: 1 });
  expect(latest?.id).toBe('other');
  await expect(
    restarted.listConversations(projectId, { after: latest, limit: 1 }),
  ).resolves.toMatchObject([{ id: first.conversationId }]);
  await expect(
    restarted.getConversation(projectId, first.conversationId, {
      before: { createdAt: first.createdAt, runId: 'z_run' },
      limit: 1,
    }),
  ).resolves.toMatchObject([{ runId: first.runId }]);
  await expect(
    restarted.getConversation(projectId, first.conversationId, { runIds: ['z_run', 'other_run'] }),
  ).resolves.toMatchObject([{ runId: 'z_run' }]);

  // A malformed persisted text block must not be treated as a valid project answer.
  database.orm
    .update(posts)
    .set({
      contentJson: JSON.stringify({ version: '1', blocks: [{ type: 'image', text: 'invalid' }] }),
    })
    .where(and(eq(posts.projectRunId, 'z_run'), eq(posts.role, 'assistant')))
    .run();
  await expect(restarted.getRun(projectId, 'z_run')).rejects.toThrow('项目对话消息格式无效');
  await expect(restarted.getRun(projectId, first.runId)).resolves.toMatchObject({
    status: 'completed',
  });
});

it('shares a pending Run result write and fences it after the Run resumes', async ({
  onTestFinished,
}) => {
  const database = new ApplicationDatabase(':memory:');
  seedProject(database);
  onTestFinished(() => database.close());
  const repository = sqliteProjectAgentRepository(database);
  const write = repository.finish;
  const started = deferred();
  const release = deferred();
  const resumeAnswer = deferred<{ text: string }>();
  const resultWrites = vi.fn(write);
  repository.finish = async (next, previous) => {
    if (next.status !== 'awaiting_clarification') return write(next, previous);
    started.resolve();
    await release.promise;
    return resultWrites(next, previous);
  };
  const answer = vi
    .fn()
    .mockResolvedValueOnce({ text: '选择页面', clarification: { question: '修改哪个页面？' } })
    .mockReturnValueOnce(resumeAnswer.promise);
  const service = createProjectAgentService({ repository, authorize: async () => {}, answer });
  const projectId = 'project_test';
  const { runId } = await service.start({
    projectId,
    clientRequestId: 'initial',
    message: '修改页面',
  });
  await started.promise;
  const statusReads = [service.getRun(projectId, runId), service.getRun(projectId, runId)];
  await new Promise<void>((resolve) => setImmediate(resolve));
  release.resolve();
  const [paused] = await Promise.all(statusReads);
  expect(paused.status).toBe('awaiting_clarification');
  expect(resultWrites).toHaveBeenCalledOnce();

  const input = { projectId, runId, submissionId: 'answer_1', message: '首页' };
  await repository.insert({
    ...paused,
    runId: 'later',
    status: 'cancelled',
    createdAt: '2099-01-01T00:00:00.000Z',
  });
  await service.resume(input);
  await expect(
    service.getConversation(projectId, paused.conversationId, { limit: 1, includeRunning: true }),
  ).resolves.toMatchObject([{ runId, status: 'running' }, { runId: 'later' }]);
  const [oldResult, oldCheckpoint] = resultWrites.mock.calls[0]!;
  await expect(write(oldResult, oldCheckpoint)).resolves.toBe(false);
  await expect(service.getRun(projectId, runId)).resolves.toMatchObject({
    status: 'running',
    resumeRequests: [{ id: input.submissionId }],
  });
  resumeAnswer.resolve({ text: '已更新' });
  await expect.poll(async () => (await service.getRun(projectId, runId)).status).toBe('completed');
  expect(answer).toHaveBeenCalledTimes(2);
});

it.for(['me', 'list'])('resumes a plan during %s edits', async (changedApi, { onTestFinished }) => {
  const directory = await mkdtemp(join(tmpdir(), 'origamix-project-plan-'));
  const database = new ApplicationDatabase(':memory:');
  const projects = new ProjectRepository(database);
  const projectService = new ProjectService(
    projects,
    fileURLToPath(new URL('../../../template', import.meta.url)),
  );
  const resolvePage = fileSchemaPageResolver(projects);
  const runs = new AgentRunRepository(database);
  const conversations = new ConversationRepository(database);
  const conversationService = new ConversationService(database, projects, conversations, runs);
  const usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  let failChild = true;
  let needsComponent = true;
  const target: { page?: ReturnType<typeof resolvePage> } = {};
  const page = createPageAgentRuntime({
    getProjectApi: projectService.getProjectApi,
    projects,
    resolvePage,
    runs,
    conversations: conversationService,
    history: conversations,
    diagnostics: new RuntimeDiagnosticService(
      projects,
      new RuntimeDiagnosticCache(),
      (projectId, pageId) => getWorkingSchemaState(resolvePage(projectId, pageId)),
    ),
    budget: DEFAULT_AGENT_RUN_BUDGET,
    audit: () => undefined,
    recordReportedUsage: () => undefined,
    engine: {
      run: async ({ tools, signal, onEvent }) => {
        const tool = tools?.find(({ name }) => name === 'complete_page_run');
        if (!tool || !signal || !target.page) throw new Error('missing page execution scope');
        if (failChild) {
          failChild = false;
          throw new Error('simulated page failure');
        }
        if (needsComponent) {
          needsComponent = false;
          const draft = tools!.find((t) => t.name === 'generate_component_draft')!;
          const input = { description: '选择患者后触发 onQuery' };
          await onEvent?.({
            type: 'tool_start',
            toolName: draft.name,
            toolCallId: 'component',
            input,
          });
          const result = await draft.execute(input, signal);
          await onEvent?.({
            type: 'tool_end',
            toolName: draft.name,
            toolCallId: 'component',
            result,
            isError: false,
          });
          return { text: '', usage };
        }
        const current = await getWorkingSchemaState(target.page);
        const read = tools!.find((t) => t.name === 'get_project_api_contracts')!;
        const data = await read.execute({ apiIds: ['list', 'detail', 'edit'] }, signal);
        expect(data).toMatchObject({
          complete: true,
          data: [{ apiId: 'list' }, { method: 'GET' }, { method: 'PUT' }],
        });
        const batch = {
          operations: [
            {
              operation: 'addFlow',
              flowId: 'flow_patients',
              flow: {
                startId: 'start',
                nodes: {
                  start: { id: 'start', type: 'start', props: {}, prev: [], next: ['list'] },
                  list: {
                    id: 'list',
                    type: 'interfaceRequest',
                    props: { apiId: 'list', queryParams: { page: { type: 'number', value: 1 } } },
                    prev: ['start'],
                    next: [],
                  },
                },
              },
            },
            {
              operation: 'setElementEventBinding',
              elementId: current.schema.layout.root,
              event: 'init',
              flowId: 'flow_patients',
            },
            {
              operation: 'updateElementProps',
              elementId: current.schema.layout.root,
              set: { padding: 16 },
            },
          ],
        };
        const preflight = tools?.find(({ name }) => name === 'validate_page_operations');
        if (!preflight) throw new Error('missing preflight');
        const { validationId } = (await preflight.execute(batch, signal)) as {
          validationId: string;
        };
        expect(validationId).toEqual(expect.any(String));
        expect((await getWorkingSchemaState(target.page)).workingVersion).toBe(
          current.workingVersion,
        );
        // Simulate an editor changing the API center after successful preflight.
        const catalog = await projectService.getProjectApi(project.id);
        const operation = catalog.operations.find((o) => o.apiId === changedApi)!;
        operation.responseSchema = { type: 'object', properties: { tenant: { type: 'string' } } };
        const reviewed = await projectService.reviewProjectApi(project.id, catalog);
        await projectService.updateProjectApi(project.id, catalog, reviewed.confirmation);
        await install();
        batch.operations[2]!.set!.padding = 99;
        const input = { outcome: 'apply_changes', validationId, response: '已调整页面容器' };
        await expect(
          tool.execute({ ...input, validationId: 'another-run' }, signal),
        ).rejects.toMatchObject({ statusCode: 422 });
        await expect(tool.execute({ ...input, ...batch }, signal)).rejects.toMatchObject({
          statusCode: 422,
        });
        await expect(preflight.execute(batch, signal)).rejects.toMatchObject({ statusCode: 422 });
        await onEvent?.({ type: 'tool_start', toolCallId: 'commit', toolName: tool.name, input });
        const result = await tool.execute(input, signal);
        await onEvent?.({
          type: 'tool_end',
          toolCallId: 'commit',
          toolName: tool.name,
          result,
          isError: false,
        });
        return { text: '', usage };
      },
    },
  });

  const engine: AgentEngine = {
    run: async ({ tools, signal, prompt }) => {
      expect(JSON.parse(prompt).apiServices).toContainEqual(
        expect.objectContaining({ serviceId: 'clinic', modules: ['患者'] }),
      );
      expect(prompt).not.toContain('/patients/{id}');
      const submit = tools?.find(({ name }) => name === 'submit_project_plan');
      if (!submit || !signal) throw new Error('missing project plan tool');
      await submit.execute(
        {
          steps: [
            {
              stepId: 'create',
              kind: 'create_page',
              page: { name: '患者管理', slug: 'patients' },
            },
            {
              stepId: 'edit',
              kind: 'run_page_agent',
              target: { createdBy: 'create' },
              instruction: '调整页面容器内边距',
              acceptance: [],
            },
          ],
        },
        signal,
      );
      return { text: '{"text":"创建页面并调整容器。"}', usage };
    },
  };
  const createPage = vi.fn(projectService.createPage.bind(projectService));
  const startPage = vi
    .fn(page.http.service.start.bind(page.http.service))
    .mockRejectedValueOnce(conflict('页面暂不可执行'));
  const repository = sqliteProjectAgentRepository(database);
  const service = createProjectAgentService({
    authorize: projectService.getSettings,
    repository,
    answer: createProjectAgent({
      getProjectApi: projectService.getProjectApi,
      getSettings: projectService.getSettings,
      getModel: async () => ({ engine, modelRef: 'fake/deterministic' }),
      budget: DEFAULT_AGENT_RUN_BUDGET,
    }),
    tools: createProjectAgentTools({
      getSettings: projectService.getSettings,
      createPage,
      resolvePage,
      pageAgent: { start: startPage, cancel: page.http.service.cancel.bind(page.http.service) },
      pageRuns: runs,
    }),
  });
  onTestFinished(async () => {
    await service.shutdown();
    await page.http.service.shutdown();
    database.close();
    await rm(directory, { recursive: true });
  });
  projectService.registerGrant('plan-grant', directory);
  const project = await projectService.createProject({
    directoryGrantId: 'plan-grant',
    name: 'Test',
    code: 'project-plan',
  });
  await projectService.updateProjectApi(project.id, patientApi(project.id));
  const install = async () => {
    const snapshot = await patientInstallation(await projectService.getProjectApi(project.id));
    await projectService.withApiInstallation(project.id, true, async (file) =>
      file.save(JSON.stringify({ snapshot, history: [] }), () => {}),
    );
  };
  await install();
  const existing = await projectService.createPage(project.id, {
    name: '患者管理',
    slug: 'patients',
  });
  const { runId } = await service.start({
    projectId: project.id,
    clientRequestId: 'mixed_plan',
    message: '创建患者管理页并调整容器',
  });
  const read = () => service.getRun(project.id, runId);
  await expect.poll(read).toMatchObject({
    status: 'awaiting_clarification',
    steps: [{ clarification: { candidatePageIds: [existing.id] } }, { status: 'pending' }],
  });
  await expect(
    service.resume({
      projectId: project.id,
      runId,
      submissionId: 'foreign',
      pageId: 'page_other',
    }),
  ).rejects.toMatchObject({ statusCode: 422 });
  await service.resume({
    projectId: project.id,
    runId,
    submissionId: 'rename',
    newPage: { name: '患者管理新版', slug: 'patients-new' },
  });
  await expect.poll(async () => (await read()).status).toBe('failed');
  const first = await read();
  const pageId = first.steps[0]?.receipt?.pageId;
  expect(pageId).toBeTruthy();
  const targetPage = resolvePage(project.id, pageId!);
  target.page = targetPage;
  const intent = { projectId: project.id, runId, submissionId: 'resume_edit' };
  await service.resume(intent);
  await service.resume(intent);
  await expect.poll(read).toMatchObject({ status: 'failed' });
  const failed = (await read()).steps[1]!.receipt!;
  const child = runs.get(failed.pageRunId!)!;
  expect(await service.findPageTask(child)).toMatchObject({ runId, status: 'retryable' });
  const retry = { ...intent, submissionId: 'retry_child', expectedPageRunId: child.id };
  await expect(service.resume({ ...retry, expectedPageRunId: 'run_other' })).rejects.toMatchObject({
    statusCode: 409,
  });
  await service.resume(retry);
  await service.resume(retry);
  await expect.poll(read).toMatchObject({ status: 'awaiting_clarification' });
  const waiting = (await read()).steps[1]!.receipt!;
  expect(waiting.pageClarification?.componentRequest?.description).toContain('onQuery');
  expect(await service.findPageTask(runs.get(waiting.pageRunId!)!)).toMatchObject({
    runId,
    status: 'awaiting_component',
    pageRunId: waiting.pageRunId,
  });
  expect(runs.get(waiting.pageRunId!)?.retryOfRunId).toBe(child.id);
  await service.withIdleProject(project.id, () =>
    projectService.installMaterial(project.id, {
      kind: 'umd',
      name: 'selector',
      version: '1.0.0',
      description: '',
      title: '患者',
      settings: '{}',
      adapter: 'react',
      source: 'module.exports={register(){return ()=>null}}',
    }),
  );
  const confirm = {
    ...intent,
    submissionId: 'component_confirm',
    expectedPageRunId: waiting.pageRunId,
    message: '使用已安装的 selector 完成页面',
  };
  const beforeResume = await getWorkingSchemaState(targetPage);
  await service.resume(confirm);
  await service.resume(confirm);
  if (changedApi === 'list') {
    await expect.poll(read).toMatchObject({ status: 'failed' });
    const rejected = (await read()).steps[1]!.receipt!;
    expect(runs.get(rejected.pageRunId!)?.errorCode).toBe('API_CONTRACT_CHANGED');
    expect((await getWorkingSchemaState(targetPage)).workingVersion).toBe(
      beforeResume.workingVersion,
    );
    const manual = await applyWorkingSchemaOperations(targetPage, {
      baseWorkingVersion: beforeResume.workingVersion,
      operations: [
        {
          operation: 'updateElementProps',
          elementId: beforeResume.schema.layout.root,
          set: { padding: 32 },
        },
      ],
    });
    await service.resume({
      ...intent,
      submissionId: 'skip_failed_child',
      skipStepId: 'edit',
      expectedUpdatedAt: (await read()).updatedAt,
      expectedPageRunId: rejected.pageRunId,
    });
    await expect.poll(read).toMatchObject({
      status: 'completed',
      steps: [{ status: 'completed' }, { status: 'skipped' }],
    });
    expect((await getWorkingSchemaState(targetPage)).workingHash).toBe(manual.workingHash);
    expect(createPage).toHaveBeenCalledOnce();
    return;
  }
  await expect.poll(read).toMatchObject({ status: 'completed' });
  const receipt = (await read()).steps[1]!.receipt!;
  expect(receipt.pageConversationId).toBe(failed.pageConversationId);
  expect(receipt.pageConversationId).toBe(waiting.pageConversationId);
  expect(await service.findPageTask(child)).toMatchObject({
    status: 'completed',
    pageRunId: receipt.pageRunId,
  });
  expect(createPage).toHaveBeenCalledOnce();
  expect(startPage).toHaveBeenCalledTimes(4);
  const completed = await read();
  expect(completed.usage?.[0]).toMatchObject({
    modelRef: 'fake/deterministic',
    source: 'injected',
  });
  const childUsage = completed.usage?.filter((entry) => entry.pageRunId);
  // The first admission failed before creating a child. Duplicate resumes must not add usage.
  expect(childUsage?.map((entry) => entry.pageRunId)).toEqual([
    failed.pageRunId,
    waiting.pageRunId,
    receipt.pageRunId,
  ]);
  expect(completed.steps[1]?.receipt).toMatchObject({ pageId, saveState: 'draft' });
  const rows = database.orm
    .select({
      scope: threads.scope,
      page_id: threads.pageId,
      role: posts.role,
      sequence: posts.sequence,
      body: sql<string>`json_extract(${posts.contentJson},'$.blocks[0].text')`,
    })
    .from(threads)
    .innerJoin(posts, eq(threads.id, posts.conversationId))
    .where(eq(threads.publicId, completed.conversationId))
    .orderBy(posts.sequence)
    .all();
  expect(rows).toEqual([
    { scope: 'project', page_id: null, role: 'user', sequence: 1, body: completed.message },
    {
      scope: 'project',
      page_id: null,
      role: 'assistant',
      sequence: 2,
      body: completed.result!.text,
    },
  ]);
  expect(conversations.listOrphanConversationIds()).toEqual([]);
  expect(
    database.orm
      .select({ page_run_id: steps.pageRunId, page_conversation_id: steps.pageConversationId })
      .from(steps)
      .where(and(eq(steps.runId, runId), eq(steps.stepId, 'edit')))
      .get(),
  ).toMatchObject({
    page_run_id: receipt.pageRunId,
    page_conversation_id: receipt.pageConversationId,
  });
  expect(
    database.orm
      .select({
        steps: sql`json_type(${projectAgentRuns.document},'$.steps')`,
        prompt: sql`json_type(${projectAgentRuns.document},'$.message')`,
        answer: sql`json_type(${projectAgentRuns.document},'$.result.text')`,
      })
      .from(projectAgentRuns)
      .where(eq(projectAgentRuns.runId, runId))
      .get(),
  ).toEqual({ steps: null, prompt: null, answer: null });
  expect(
    await repository.finish(
      { ...completed, status: 'failed', steps: [] },
      { status: 'running', updatedAt: completed.updatedAt },
    ),
  ).toBe(false);
  expect((await read()).steps).toEqual(completed.steps);
  // Simulate losing the parent checkpoint after the persisted child admission.
  await repository.finish(
    {
      ...completed,
      status: 'interrupted',
      steps: completed.steps.map((step) =>
        step.kind === 'run_page_agent' ? { ...step, status: 'running', receipt: undefined } : step,
      ),
    },
    completed,
  );
  await service.resume({ ...intent, submissionId: 'recover_child' });
  await expect.poll(read).toMatchObject({ status: 'completed' });
  expect((await read()).steps[1]?.receipt?.pageRunId).toBe(completed.steps[1]?.receipt?.pageRunId);
  expect(createPage).toHaveBeenCalledOnce();
  expect(startPage).toHaveBeenCalledTimes(4);
  const working = await getWorkingSchemaState(targetPage);
  expect(working.schema.flows.flow_patients?.nodes.list?.props.apiId).toBe('list');
  expect(working.schema.elements[working.schema.layout.root]?.props.padding).toBe(16);
  await saveWorkingRevision(targetPage, working.workingVersion);
  expect((await read()).steps[1]?.receipt?.saveState).toBe('saved');
  const newer = await applyWorkingSchemaOperations(targetPage, {
    baseWorkingVersion: (await getWorkingSchemaState(targetPage)).workingVersion,
    operations: [
      {
        operation: 'updateElementProps',
        elementId: working.schema.layout.root,
        set: { padding: 32 },
      },
    ],
  });
  await saveWorkingRevision(targetPage, newer.workingVersion);
  expect((await read()).steps[1]?.receipt?.saveState).toBe('saved');
});

it('requires a current deletion confirmation and deduplicates the approved operation', async ({
  onTestFinished,
}) => {
  const directory = await mkdtemp(join(tmpdir(), 'origamix-confirm-delete-'));
  const database = new ApplicationDatabase(':memory:');
  const projects = new ProjectRepository(database);
  const projectService = new ProjectService(
    projects,
    fileURLToPath(new URL('../../../template', import.meta.url)),
  );
  const deletePage = vi.fn(projectService.deletePage.bind(projectService));
  projectService.registerGrant('delete-grant', directory);
  const { id: projectId } = await projectService.createProject({
    directoryGrantId: 'delete-grant',
    name: 'Deletion test',
    code: 'deletion-test',
  });
  const page = await projectService.createPage(projectId, { name: 'Patients', slug: 'patients' });
  const service = createProjectAgentService({
    authorize: projectService.getSettings,
    repository: sqliteProjectAgentRepository(database),
    answer: async () => ({
      text: '请确认删除',
      plan: [
        { kind: 'delete_page', stepId: 'delete', target: { pageId: page.id } },
        { kind: 'create_page', stepId: 'next', page: { name: 'Replacement', slug: 'replacement' } },
      ],
    }),
    tools: createProjectAgentTools({
      getSettings: projectService.getSettings,
      createPage: projectService.createPage.bind(projectService),
      checkPageDeletion: projectService.checkPageDeletion,
      deletePage,
      resolvePage: fileSchemaPageResolver(projects),
      pageAgent: { start: vi.fn(), cancel: vi.fn() },
      pageRuns: new AgentRunRepository(database),
    }),
  });
  onTestFinished(async () => {
    await service.shutdown();
    database.close();
    await rm(directory, { recursive: true });
  });
  const start = async (runId: string) => {
    await service.start({ projectId, clientRequestId: runId, message: '删除患者页面' });
    const read = () => service.getRun(projectId, runId);
    await expect.poll(read).toMatchObject({ status: 'awaiting_confirmation' });
    return { read, operationId: (await read()).steps[0]!.confirmation!.operationId };
  };
  const { shell } = await projectService.getSettings(projectId);
  await projectService.updateSettings({ projectId, shell: { ...shell, homePageId: page.id } });
  await service.start({ projectId, clientRequestId: 'referenced', message: '删除首页' });
  await expect
    .poll(() => service.getRun(projectId, 'referenced'))
    .toMatchObject({
      status: 'failed',
      steps: [
        { status: 'failed', message: expect.stringContaining('仍被项目设置引用') },
        { status: 'pending' },
      ],
    });
  await projectService.updateSettings({ projectId, shell });
  const rejected = await start('rejected');
  await service.decide({
    projectId,
    runId: 'rejected',
    operationId: rejected.operationId,
    decision: 'reject',
  });
  await expect(
    service.resume({ projectId, runId: 'rejected', submissionId: 'restart' }),
  ).rejects.toMatchObject({ statusCode: 409 });
  expect(deletePage).not.toHaveBeenCalled();

  const { read, operationId } = await start('delete_run');
  await expect(
    service.resume({ projectId, runId: 'delete_run', submissionId: 'bypass' }),
  ).rejects.toMatchObject({ statusCode: 409 });
  expect(projects.getPage(projectId, page.id)).toBeDefined();
  await projectService.renamePage(projectId, page.id, 'Patients renamed');
  await service.decide({ projectId, runId: 'delete_run', operationId, decision: 'approve' });
  await expect.poll(read).toMatchObject({ status: 'failed' });
  expect(projects.getPage(projectId, page.id)).toBeDefined();
  await service.resume({ projectId, runId: 'delete_run', submissionId: 'review_again' });
  await expect.poll(read).toMatchObject({ status: 'awaiting_confirmation' });
  const freshId = (await read()).steps[0]!.confirmation!.operationId;
  expect(freshId).not.toBe(operationId);
  const decision = {
    projectId,
    runId: 'delete_run',
    operationId: freshId,
    decision: 'approve' as const,
  };
  await service.decide(decision);
  await service.decide(decision);
  await expect.poll(read).toMatchObject({ status: 'completed' });
  expect(projects.getPage(projectId, page.id)).toBeUndefined();
  expect((await read()).steps[1]).toMatchObject({ status: 'completed' });
  expect(deletePage).toHaveBeenCalledTimes(2);
});

it('retains plan review across reload and skips only a failed page and its dependants', async ({
  onTestFinished,
}) => {
  const directory = await mkdtemp(join(tmpdir(), 'om-review-'));
  const database = new ApplicationDatabase(':memory:');
  const projects = new ProjectRepository(database);
  const ps = new ProjectService(
    projects,
    fileURLToPath(new URL('../../../template', import.meta.url)),
  );
  ps.registerGrant('root', directory);
  const { id: projectId } = await ps.createProject({
    directoryGrantId: 'root',
    name: 'Test',
    code: 'plan',
  });
  const create = vi.fn(ps.createPage.bind(ps));
  const startChild = vi.fn();
  const open = () =>
    createProjectAgentService({
      authorize: ps.getSettings,
      repository: sqliteProjectAgentRepository(database),
      answer: async () => ({
        text: '计划',
        plan: [
          { kind: 'create_page', stepId: 'first', page: { slug: 'first', name: 'First' } },
          { kind: 'create_page', stepId: 'second', page: { slug: 'second', name: 'Second' } },
          {
            kind: 'run_page_agent',
            stepId: 'edit',
            target: { createdBy: 'second' },
            instruction: 'edit',
            acceptance: [],
          },
          { kind: 'create_page', stepId: 'third', page: { slug: 'third', name: 'Third' } },
        ],
      }),
      tools: createProjectAgentTools({
        getSettings: ps.getSettings,
        createPage: create,
        resolvePage: fileSchemaPageResolver(projects),
        pageAgent: { start: startChild, cancel: vi.fn() },
        pageRuns: new AgentRunRepository(database),
      }),
    });
  let service = open();
  onTestFinished(async () => {
    await service.shutdown();
    database.close();
    await rm(directory, { recursive: true, force: true });
  });
  const start = async (runId: string) => {
    await service.start({
      projectId,
      clientRequestId: runId,
      reviewPlan: true,
      message: '创建应用',
    });
    const read = () => service.getRun(projectId, runId);
    await expect.poll(read).toMatchObject({ status: 'awaiting_confirmation' });
    const operationId = (await read()).planReview!.operationId;
    return { read, operationId, projectId, runId };
  };
  const rejected = await start('reject');
  await service.decide({ ...rejected, decision: 'reject' });
  await expect(service.resume({ ...rejected, submissionId: 'bypass' })).rejects.toMatchObject({
    statusCode: 409,
  });
  const plan = await start('approve');
  await service.shutdown();
  service = open();
  expect(create).not.toHaveBeenCalled();
  await expect(service.resume({ ...plan, submissionId: 'bypass' })).rejects.toMatchObject({
    statusCode: 409,
  });
  create.mockImplementationOnce(ps.createPage.bind(ps)).mockRejectedValueOnce(conflict('模拟失败'));
  await service.decide({ ...plan, decision: 'approve' });
  await expect.poll(plan.read).toMatchObject({ status: 'failed' });
  const skip = {
    projectId,
    runId: plan.runId,
    submissionId: 'skip',
    skipStepId: 'second',
    expectedUpdatedAt: (await plan.read()).updatedAt,
  };
  await expect(service.resume({ ...skip, skipStepId: 'first' })).rejects.toMatchObject({
    statusCode: 409,
  });
  await expect(service.resume({ ...skip, expectedUpdatedAt: 'stale' })).rejects.toMatchObject({
    statusCode: 409,
  });
  await service.resume(skip);
  await expect.poll(plan.read).toMatchObject({
    status: 'completed',
    steps: [
      { status: 'completed' },
      { status: 'skipped' },
      { status: 'skipped' },
      { status: 'completed' },
    ],
  });
  await service.resume(skip);
  expect(startChild).not.toHaveBeenCalled();
  expect(create).toHaveBeenCalledTimes(3);
  expect(
    ps
      .listPages(projectId)
      .map((p) => p.slug)
      .sort(),
  ).toEqual(['first', 'third']);
});
