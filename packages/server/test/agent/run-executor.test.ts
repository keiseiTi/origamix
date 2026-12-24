import { desktopAgentUsage } from '@/agent/usage/agent-usage-repository';
import { seedProject } from '../helpers/seed-project';
import { SCHEMA_VERSION } from '@origamix/shared';
import { deferred } from '../helpers/deferred';
import { FakeAgentEngine } from '../fixtures/fake-agent-engine';
import { Type } from '@sinclair/typebox';
import { describe, expect, it, vi } from 'vitest';
import { ApplicationDatabase } from '@/database/database';
import { AgentRunRepository } from '@/agent/persistence/run-repository';
import { ConversationRepository } from '@/conversations/conversation-repository';
import { ProjectRepository } from '@/projects/desktop/project-repository';
import { AgentRunService } from '@/agent/page/run-service';
import { ConversationService } from '@/conversations/conversation-service';
import {
  AgentEngineError,
  workingCommitUnconfirmed,
  type AgentEngineRequest,
} from '@/agent/model/agent-engine';
import { RunExecutor } from '@/agent/page/run-executor';
import { AgentService } from '@/agent/page/agent-service';
import { AgentEventBroker } from '@/agent/events/event-broker';
import { createProjectManifest } from '@/projects/shared/project-manifest';
import * as schemaService from '@/schema/schema-service';
import type { ContextAssembler } from '@/agent/context/context-assembler';

const setup = (
  handler: (
    request: AgentEngineRequest,
    call: number,
  ) => Promise<{
    text: string;
    usage: { inputTokens: number; outputTokens: number; totalTokens: number };
  }>,
) => {
  const database = new ApplicationDatabase(':memory:');
  seedProject(database, { projectId: 'project_test', path: '/tmp/project-test', name: 'Test' }, [
    { pageId: 'page_test', slug: 'home', name: 'Home' },
  ]);
  const projects = new ProjectRepository(database);
  const runs = new AgentRunRepository(database);
  const conversations = new ConversationService(
    database,
    projects,
    new ConversationRepository(database),
    runs,
  );
  let calls = 0;
  const engine = new FakeAgentEngine(async (request) => handler(request, ++calls));
  const context = {
    assemble: async (input: { currentRequest: string }) => ({
      version: '1',
      savedRevisionId: 'revision_base',
      currentWorkingVersion: 1,
      logicSummary: '{}',
      systemPolicy: 'policy',
      currentRequest: input.currentRequest,
      history: [],
      materialCatalog: '[]',
      schemaOutline: '{}',
      schemaFragment: '{}',
      productDocs: [],
      sizeChars: 10,
      truncated: { history: false, schema: false, docs: false, summary: false },
    }),
  } satisfies Pick<ContextAssembler, 'assemble'>;
  const currentState = () => ({
    workingVersion: 1,
    schema: {
      elements: {
        element_root: { type: 'container', props: {} },
        button_target: { type: 'button', props: { children: '提交', alias: '提交按钮' } },
        button_other: { type: 'button', props: { children: '提交', alias: '提交按钮' } },
      },
      layout: {
        root: 'element_root',
        structure: {
          element_root: ['button_target', 'button_other'],
          button_target: [],
          button_other: [],
        },
      },
      flows: {},
      bindElements: [],
      context: { globalVariables: [] },
      extensions: { origamix: { schemaVersion: SCHEMA_VERSION } },
    },
  });
  const getCurrentState = vi.fn(async () => currentState());
  const loadSnapshot = vi.fn(
    async (page: Parameters<typeof schemaService.getPageAgentSnapshot>[0]) => ({
      manifest: {
        ...createProjectManifest({
          projectId: 'project_test',
          name: 'Test',
          code: 'test',
          pageDirectory: 'pages',
        }),
        pages: [{ pageId: page.pageId, name: 'Home', slug: 'home' }],
      },
      working: {
        ...currentState(),
        revisionId: 'revision_base',
        workingHash: 'hash',
        savedSchemaHash: 'hash',
        baselineHash: 'hash',
      },
    }),
  );
  const runService = new AgentRunService(runs);
  const executor = new RunExecutor({
    recordReportedUsage: desktopAgentUsage(database).record,
    projects,
    runs,
    conversations,
    runService,
    context,
    loadSnapshot,
    engine,
    createTools: () => [
      {
        tool: {
          name: 'complete_page_run',
          description: 'terminal',
          parameters: Type.Object({}),
          execute: async (raw) => {
            const input = raw as { outcome?: string; response?: string };
            const run = runs.listActive()[0]!;
            await runService.transition(run.id, 'deciding', {
              outcome: input.outcome === 'apply_changes' ? 'changed' : 'answered_only',
              outcomeJson: raw,
            });
            if (input.outcome === 'apply_changes') {
              await runService.transition(run.id, 'validating');
              if (input.response === 'invalid') {
                await runService.transition(run.id, 'repairing', {
                  repairAttempts: run.repairAttempts + 1,
                });
                throw new Error('第 19 个 Operation 的 size 属性无效');
              }
              await runService.recordWorkingCommit(run.id, 2, 'hash_result');
              await runService.transition(run.id, 'committing');
            }
            return {
              accepted: true,
              outcome: input.outcome === 'apply_changes' ? 'changed' : 'answered_only',
              response: input.response ?? '已完成。',
              ...(input.outcome === 'apply_changes' ? { resultWorkingVersion: 2 } : {}),
            };
          },
        },
        policy: {
          toolName: 'complete_page_run',
          scope: 'page_write',
          risk: 'low',
          requiresConfirmation: false,
        },
      },
    ],
  });
  const events = new AgentEventBroker();
  const service = new AgentService({
    projects,
    conversations,
    runService,
    runs,
    executor,
    events,
    getCurrentState,
  });
  const input = (message: string, clientRequestId = message) => ({
    version: '1' as const,
    projectId: 'project_test',
    pageId: 'page_test',
    clientRequestId,
    baseWorkingVersion: 1,
    content: { version: '1' as const, blocks: [{ type: 'text' as const, text: message }] },
  });
  const run = async (request: ReturnType<typeof input>) =>
    (await service.start(request)).completion!;
  return {
    database,
    runs,
    conversations,
    runService,
    executor,
    events,
    getCurrentState,
    loadSnapshot,
    service,
    run,
    input,
    calls: () => calls,
    projects,
  };
};

const usage = { inputTokens: 2, outputTokens: 3, totalTokens: 5 };

const complete = async (
  request: AgentEngineRequest,
  input: { outcome: 'answer_only' | 'apply_changes'; response: string },
) => {
  const tool = request.tools?.find(({ name }) => name === 'complete_page_run');
  if (!tool) throw new Error('complete_page_run tool missing');
  await request.onEvent?.({
    type: 'tool_start',
    toolCallId: 'call_terminal',
    toolName: tool.name,
    input,
  });
  const result = await tool.execute(input, request.signal!);
  await request.onEvent?.({
    type: 'tool_end',
    toolCallId: 'call_terminal',
    toolName: tool.name,
    result,
    isError: false,
  });
};

describe('Agent execution through AgentService', () => {
  it('keeps per-turn cache evidence separate from reported totals after settlement', async () => {
    const fixture = setup(async (request) => {
      for (const cached of [0, 1]) {
        request.budget?.beforeRequest(2, 128000, 16000);
        await request.onEvent?.({
          type: 'model_usage',
          metrics: {
            estimatedInputTokens: 2,
            inputBytes: 4,
            systemBytes: 2,
            toolDefinitionBytes: 0,
            userBytes: 2,
            assistantBytes: 0,
            toolResultBytes: 0,
            inputTokens: 2,
            outputTokens: 3,
            cacheReadTokens: cached,
            cacheWriteTokens: 0,
            inputUsageEstimated: false,
            outputUsageEstimated: false,
            durationMs: 1,
            toolCalls: 1,
            repeatedToolCalls: 0,
          },
        });
        request.budget?.recordUsage(usage);
      }
      await complete(request, { outcome: 'answer_only', response: '已回答' });
      return { text: '已回答', usage, budgetTracked: true };
    });
    try {
      const result = await fixture.run(fixture.input('不应在用量中出现的私密内容', 'usage-turns'));
      const row = fixture.database.connection
        .prepare(
          'SELECT model_ref,model_turns_json,reported_input_tokens FROM page_agent_runs WHERE run_id=?',
        )
        .get(result.runId)!;
      expect(row.reported_input_tokens).toBe(4);
      expect(row.model_turns_json).not.toContain('私密内容');
      expect(JSON.parse(String(row.model_turns_json))).toMatchObject([
        { requestIndex: 1, cacheReadTokens: 0, modelRef: row.model_ref },
        { requestIndex: 2, cacheReadTokens: 1, modelRef: row.model_ref },
      ]);
    } finally {
      fixture.database.close();
    }
  });

  it('passes different question phrasings to the model with the same terminal capability', async () => {
    const fixture = setup(async (request) => {
      expect(request.tools?.map(({ name }) => name)).toEqual(['complete_page_run']);
      expect(request.systemPrompt).toContain('ORIGAMIX_CONTEXT');
      await complete(request, { outcome: 'answer_only', response: '使用表单物料。' });
      return { text: '使用表单物料。', usage };
    });
    await expect(fixture.run(fixture.input('你是谁？'))).resolves.toMatchObject({
      status: 'completed',
      outcome: 'answered_only',
    });
    await expect(fixture.run(fixture.input('可以介绍一下你自己吗？'))).resolves.toMatchObject({
      status: 'completed',
      outcome: 'answered_only',
      text: '使用表单物料。',
    });
    await expect(fixture.run(fixture.input('表单如何搭建'))).resolves.toMatchObject({
      status: 'completed',
      outcome: 'answered_only',
      text: '使用表单物料。',
    });
    expect(fixture.calls()).toBe(3);
    expect(fixture.loadSnapshot).toHaveBeenCalledTimes(3);
    fixture.database.close();
  });

  it('keeps assistant text and a successful Schema commit as separate outcomes', async () => {
    const fixture = setup(async (request) => {
      await complete(request, { outcome: 'apply_changes', response: '已提交。' });
      return { text: '已提交。', usage };
    });
    const result = await fixture.run(fixture.input('创建一个表单页面'));
    expect(result).toMatchObject({
      status: 'completed',
      text: '已提交。',
      resultWorkingVersion: 2,
    });
    expect(fixture.runs.get(result.runId)).toMatchObject({
      status: 'completed',
      resultWorkingVersion: 2,
      modelCalls: 1,
      toolCalls: 1,
      inputTokens: 2,
      outputTokens: 3,
    });
    fixture.database.close();
  });

  it('fails safely when the model omits the terminal decision', async () => {
    const rejected = setup(async (request) => {
      expect(request.tools?.map(({ name }) => name)).toEqual(['complete_page_run']);
      return { text: '', usage };
    });
    const rejectedResult = await rejected.run(rejected.input('添加默认表格'));
    expect(rejectedResult).toMatchObject({ status: 'failed' });
    const rejectedRun = rejected.runs.get(rejectedResult.runId)!;
    expect(rejectedRun.errorMessage).toBe('模型在协议修复后仍未提交 complete_page_run');
    expect(
      rejected.conversations
        .history(rejectedRun.projectId, rejectedRun.pageId, rejectedRun.conversationId)
        .find(({ role }) => role === 'assistant')?.content.blocks,
    ).toEqual([
      {
        type: 'text',
        text: '本次请求未完成：模型在协议修复后仍未提交 complete_page_run',
      },
    ]);
    rejected.database.close();

    const invalidTerminal = setup(async (request) => {
      await request.onEvent?.({
        type: 'tool_end',
        toolCallId: 'invalid-terminal',
        toolName: 'complete_page_run',
        result: new Error('operations[0].parentId 必须是有效元素 ID'),
        isError: true,
      });
      return { text: '', usage };
    });
    const invalidResult = await invalidTerminal.run(invalidTerminal.input('新建表单和输入框'));
    expect(invalidTerminal.runs.get(invalidResult.runId)).toMatchObject({
      status: 'failed',
      errorCode: 'TOOL_ERROR',
      errorMessage: '操作链未能通过服务端校验：operations[0].parentId 必须是有效元素 ID',
    });
    invalidTerminal.database.close();

    const failed = setup(async () => {
      throw new AgentEngineError('PROVIDER_ERROR', '模型服务调用失败');
    });
    await expect(failed.run(failed.input('表单如何搭建'))).resolves.toMatchObject({
      status: 'failed',
    });
    failed.database.close();
  });

  it('repairs one rejected complete Operation List against the original baseline', async () => {
    const fixture = setup(async (request, call) => {
      const tool = request.tools!.find(({ name }) => name === 'complete_page_run')!;
      if (call === 1) {
        const submission = {
          outcome: 'apply_changes',
          response: 'invalid',
          operations: [{ operation: 'removeElement', elementId: 'button_target' }],
        };
        await request.onEvent?.({
          type: 'tool_start',
          toolCallId: 'invalid',
          toolName: tool.name,
          input: submission,
        });
        let error: unknown;
        try {
          await tool.execute(submission, request.signal!);
        } catch (caught) {
          error = caught;
        }
        await request.onEvent?.({
          type: 'tool_end',
          toolCallId: 'invalid',
          toolName: tool.name,
          result: { message: error instanceof Error ? error.message : 'invalid' },
          isError: true,
        });
      } else {
        expect(request.prompt).toContain('第 19 个 Operation');
        expect(request.prompt).toContain('原始 base Working Version');
        expect(request.prompt).toContain('"previousSubmission":{"outcome":"apply_changes"');
        expect(request.prompt).toContain('"elementId":"button_target"');
        await complete(request, { outcome: 'apply_changes', response: '修复后已提交。' });
      }
      return { text: '', usage };
    });
    await expect(fixture.run(fixture.input('修改二十个节点'))).resolves.toMatchObject({
      status: 'completed',
      outcome: 'changed',
      resultWorkingVersion: 2,
      text: '修复后已提交。',
    });
    expect(fixture.calls()).toBe(2);
    fixture.database.close();
  });

  it.each(['WORKING_VERSION_CONFLICT', 'WORKING_COMMIT_UNCONFIRMED'])(
    'does not replay after %s feedback',
    async (code) => {
      const fixture = setup(async (request) => {
        await request.onEvent?.({
          type: 'tool_start',
          toolName: 'complete_page_run',
          toolCallId: 'unsafe',
          input: { outcome: 'apply_changes', operations: [] },
        });
        const run = fixture.runs.listActive()[0]!;
        await fixture.runService.transition(run.id, 'deciding', { operationDigest: 'test-digest' });
        await fixture.runService.transition(run.id, 'validating');
        await request.onEvent?.({
          type: 'tool_end',
          toolName: 'complete_page_run',
          toolCallId: 'unsafe',
          isError: true,
          result:
            code === 'WORKING_COMMIT_UNCONFIRMED' ? workingCommitUnconfirmed() : { message: code },
        });
        return { text: '', usage };
      });
      const receiptReader = vi.spyOn(schemaService, 'getAgentWorkingCommitEvidence');
      if (code === 'WORKING_COMMIT_UNCONFIRMED')
        receiptReader.mockRejectedValueOnce(new Error('temporarily unavailable'));
      try {
        const request = fixture.input('修改流程');
        const started = await fixture.service.start(request);
        const result = (await started.completion)!;
        expect(result.status).toBe('failed');
        expect(fixture.calls()).toBe(1);
        expect(fixture.runs.get(result.runId)).toMatchObject({
          errorCode: code,
          failureStage: 'validating',
        });
        if (code === 'WORKING_COMMIT_UNCONFIRMED') {
          await expect(
            fixture.service.start({
              ...request,
              conversationId: started.conversationId,
              clientRequestId: 'retry-unconfirmed',
              retryOfRunId: started.run.id,
            }),
          ).rejects.toMatchObject({ statusCode: 409 });
        }
      } finally {
        receiptReader.mockRestore();
        fixture.database.close();
      }
    },
  );

  it('keeps a committed Working update successful when the model fails afterward', async () => {
    const fixture = setup(async (request) => {
      await complete(request, { outcome: 'apply_changes', response: '页面已修改。' });
      throw new AgentEngineError('PROVIDER_ERROR', 'terminal transport failed');
    });
    const result = await fixture.run(fixture.input('修改页面'));
    expect(result).toMatchObject({
      status: 'completed',
      text: '页面已修改。',
      resultWorkingVersion: 2,
    });
    expect(fixture.runs.get(result.runId)).toMatchObject({
      status: 'completed',
      outcome: 'changed',
      resultWorkingVersion: 2,
    });
    expect(
      fixture.events
        .subscribe(result.runId, -1, () => undefined)
        .replay.find((event) => event.type === 'run.completed'),
    ).toMatchObject({ payload: { response: '页面已修改。' } });
    fixture.database.close();
  });

  it('uses the persisted terminal decision when the provider omits its tool-end event', async () => {
    const fixture = setup(async (request) => {
      const terminal = request.tools?.find(({ name }) => name === 'complete_page_run');
      if (!terminal) throw new Error('complete_page_run tool missing');
      await terminal.execute(
        { outcome: 'apply_changes', response: '页面已按请求重建。' },
        request.signal!,
      );
      return { text: '', usage };
    });
    const result = await fixture.run(fixture.input('重置页面并新建表单'));
    expect(result).toMatchObject({
      status: 'completed',
      outcome: 'changed',
      text: '页面已按请求重建。',
      resultWorkingVersion: 2,
    });
    expect(fixture.runs.get(result.runId)).toMatchObject({
      status: 'completed',
      outcome: 'changed',
      resultWorkingVersion: 2,
    });
    fixture.database.close();
  });

  it('converges to success when cancellation races after the Working commit point', async () => {
    const fixture = setup(async (request) => {
      await complete(request, { outcome: 'apply_changes', response: '页面已提交。' });
      const active = fixture.runs.listActive()[0]!;
      expect((await fixture.service.cancel(active.id, 'cancel-after-commit')).status).toBe(
        'committing',
      );
      return { text: '', usage };
    });
    const result = await fixture.run(fixture.input('修改并尝试取消'));
    expect(result).toMatchObject({
      status: 'completed',
      resultWorkingVersion: 2,
      text: '页面已提交。',
    });
    expect(fixture.runs.get(result.runId)?.status).toBe('completed');
    fixture.database.close();
  });

  it('drains an active run on shutdown and rejects new submissions before persistence closes', async () => {
    let notifyStarted!: () => void;
    const engineStarted = new Promise<void>((resolve) => {
      notifyStarted = resolve;
    });
    const fixture = setup(async (request) => {
      notifyStarted();
      await new Promise<void>((resolve) => {
        request.signal?.addEventListener('abort', () => resolve(), { once: true });
      });
      throw new AgentEngineError('CANCELLED', 'cancelled');
    });
    const pending = fixture.run(fixture.input('表单如何搭建'));
    await engineStarted;
    const runId = fixture.runs.listActive()[0]!.id;
    const closing = fixture.service.shutdown();
    await expect(fixture.service.start(fixture.input('late request'))).rejects.toThrow(
      '服务正在关闭',
    );
    await closing;
    await expect(pending).resolves.toMatchObject({ status: 'cancelled' });
    expect(fixture.runs.get(runId)?.status).toBe('cancelled');
    expect(fixture.events.isTerminal(runId)).toBe(true);
    fixture.database.close();
  });

  it('times out without abandoning a still-running task, then permits shutdown retry', async () => {
    const entered = deferred();
    const release = deferred();
    const fixture = setup(async () => {
      entered.resolve();
      await release.promise;
      throw new AgentEngineError('CANCELLED', 'cancelled');
    });
    try {
      const pending = fixture.run(fixture.input('slow cancellation'));
      await entered.promise;
      await expect(fixture.service.shutdown(10)).rejects.toThrow('关闭超时');
      expect(fixture.runs.listActive()[0]?.status).toBe('cancelling');
      release.resolve();
      await fixture.service.shutdown();
      expect(await pending).toMatchObject({ status: 'cancelled' });
      expect(fixture.runs.listActive()).toEqual([]);
    } finally {
      release.resolve();
      fixture.database.close();
    }
  });

  it('fences an in-flight startup before a closing service can create its Run', async () => {
    const entered = deferred();
    const release = deferred();
    const fixture = setup(async () => ({ text: 'unexpected', usage }));
    fixture.getCurrentState.mockImplementationOnce(async () => {
      entered.resolve();
      await release.promise;
      return { workingVersion: 1 } as Awaited<ReturnType<typeof fixture.getCurrentState>>;
    });
    try {
      const pending = fixture.service.start(fixture.input('pending startup'));
      const rejected = expect(pending).rejects.toThrow('服务正在关闭');
      await entered.promise;
      const closing = fixture.service.shutdown();
      release.resolve();
      await closing;
      await rejected;
      expect(fixture.runs.listActive()).toEqual([]);
      expect(fixture.calls()).toBe(0);
    } finally {
      release.resolve();
      fixture.database.close();
    }
  });

  it.each(['internal', 'controlled'] as const)(
    'redacts %s failures in durable state, messages and SSE',
    async (kind) => {
      const unsafe =
        'read /Users/synthetic/private/schema.json C:\\Users\\synthetic\\schema.json sk-synthetic123456789 password=fake-secret';
      const fixture = setup(async () => {
        if (kind === 'controlled') throw new AgentEngineError('TOOL_ERROR', unsafe);
        throw new Error(unsafe);
      });
      try {
        const started = await fixture.service.start(fixture.input('redaction'));
        expect(await started.completion).toMatchObject({ status: 'failed' });
        const persisted = fixture.runs.get(started.run.id)!;
        const events = fixture.events.subscribe(started.run.id, -1, () => undefined);
        const evidence = JSON.stringify({
          persisted,
          events: events.replay,
          history: fixture.conversations.history(
            'project_test',
            'page_test',
            started.conversationId,
          ),
        });
        for (const secret of [
          '/Users/synthetic',
          'C:\\Users\\synthetic',
          'sk-synthetic123456789',
          'fake-secret',
        ])
          expect(evidence).not.toContain(secret);
        if (kind === 'internal') expect(persisted.errorMessage).toBe('Agent 运行失败，请重试。');
        events.close();
      } finally {
        fixture.database.close();
      }
    },
  );
});

describe('Agent startup ownership', () => {
  it('rejects another request for the same active page while preserving exact-request retries', async () => {
    const entered = deferred();
    const fixture = setup(async (request) => {
      entered.resolve();
      await new Promise<void>((resolve) =>
        request.signal!.addEventListener('abort', () => resolve(), { once: true }),
      );
      throw new AgentEngineError('CANCELLED', 'cancelled');
    });
    try {
      const first = await fixture.service.start(fixture.input('first'));
      await entered.promise;
      expect((await fixture.service.start(fixture.input('first'))).run.id).toBe(first.run.id);
      await expect(fixture.service.start(fixture.input('another'))).rejects.toMatchObject({
        statusCode: 409,
      });
      expect(fixture.runs.listActive()).toHaveLength(1);
      const project = fixture.projects.getProject('project_test')!;
      const page = fixture.projects.getPage(project.id, 'page_test')!;
      const extras = Array.from({ length: 4 }, (_, index) => ({
        ...page,
        id: `page_extra_${index}`,
        slug: `extra-${index}`,
      }));
      fixture.projects.reconcile(project, [page, ...extras]);
      for (const extra of extras.slice(0, 3))
        await fixture.service.start({ ...fixture.input(extra.id), pageId: extra.id });
      await expect(
        fixture.service.start({ ...fixture.input('full'), pageId: extras[3]!.id }),
      ).rejects.toMatchObject({ statusCode: 429 });
      expect(fixture.runs.listActive()).toHaveLength(4);
      await fixture.service.shutdown();
      expect(await first.completion).toMatchObject({ status: 'cancelled' });
    } finally {
      fixture.database.close();
    }
  });
  it('accepts only a current clarification candidate from the same page and conversation', async () => {
    const fixture = setup(async (request) => {
      expect(request.prompt).toContain('"selectedElementId":"button_target"');
      await complete(request, { outcome: 'answer_only', response: 'ok' });
      return { text: 'ok', usage };
    });
    try {
      const source = fixture.conversations.startRun({
        ...fixture.input('请选择目标', 'clarification-source'),
        modelRef: 'fake',
        runKind: 'page_assistant',
        budget: {
          maxModelCalls: 1,
          maxToolCalls: 1,
          maxOutputTokens: 100,
          maxDurationMs: 1_000,
          maxSchemaBytes: 1_000,
          maxRepairAttempts: 0,
        },
        promptVersion: '1',
        policyVersion: '1',
        toolsetVersion: '1',
        materialManifestVersion: '1',
      });
      await fixture.runService.transition(source.run.id, 'preparing');
      await fixture.runService.transition(source.run.id, 'reasoning');
      await fixture.runService.transition(source.run.id, 'deciding', {
        outcome: 'needs_clarification',
        outcomeJson: {
          clarificationId: 'clarification_one',
          baseWorkingVersion: 1,
          question: '选择按钮',
          candidates: [
            { elementId: 'button_target', label: '提交按钮' },
            { elementId: 'button_other', label: '提交按钮' },
          ],
        },
      });
      await fixture.runService.transition(source.run.id, 'completed');
      const followUp = {
        ...fixture.input('选择提交按钮', 'clarification-follow-up'),
        conversationId: source.conversation.id,
        clarification: {
          runId: source.run.id,
          clarificationId: 'clarification_one',
          selectedElementId: 'button_target',
        },
      };
      const started = await fixture.service.start(followUp);
      await expect(started.completion).resolves.toMatchObject({ status: 'completed' });
      await expect(fixture.service.start(followUp)).resolves.toMatchObject({
        run: { id: started.run.id },
      });
      expect(
        fixture.conversations.history('project_test', 'page_test', source.conversation.id),
      ).toContainEqual(
        expect.objectContaining({
          runId: started.run.id,
          role: 'user',
          content: {
            version: '1',
            blocks: [
              { type: 'text', text: '选择提交按钮' },
              { type: 'clarification_selection', selection: followUp.clarification },
            ],
          },
        }),
      );
      await expect(
        fixture.service.start({
          ...followUp,
          clarification: { ...followUp.clarification, selectedElementId: 'button_other' },
        }),
      ).rejects.toThrow('clientRequestId 已用于不同请求');
      expect(fixture.calls()).toBe(1);
      await expect(
        fixture.service.start({
          ...followUp,
          clientRequestId: 'clarification-invalid',
          clarification: { ...followUp.clarification, selectedElementId: 'button_missing' },
        }),
      ).rejects.toThrow('澄清选项已过期或不属于当前页面');
    } finally {
      fixture.database.close();
    }
  });

  it('deduplicates concurrent requests before routing and shares one execution', async () => {
    const release = deferred();
    const fixture = setup(async (request) => {
      await release.promise;
      await complete(request, { outcome: 'answer_only', response: 'answer' });
      return { text: 'answer', usage };
    });
    const request = fixture.input('表单如何搭建', 'same-request');
    try {
      const [first, second] = await Promise.all([
        fixture.service.start(request),
        fixture.service.start(request),
      ]);
      expect(first.run.id).toBe(second.run.id);
      expect(first.completion).toBe(second.completion);
      expect(first.completion).toBeDefined();
      expect(fixture.getCurrentState).toHaveBeenCalledTimes(1);
      release.resolve();
      await first.completion;
      expect(fixture.calls()).toBe(1);
      const replay = await fixture.service.start(request);
      expect(replay.run.status).toBe('completed');
      expect(replay.completion).toBeUndefined();
      const subscription = fixture.events.subscribe(first.run.id, -1, () => {});
      expect(subscription.replay.map((event) => event.type)).toEqual([
        'run.queued',
        'run.completed',
      ]);
      subscription.close();
      await expect(
        fixture.service.start({
          ...request,
          content: { version: '1', blocks: [{ type: 'text', text: 'changed' }] },
        }),
      ).rejects.toThrow();
      expect(fixture.calls()).toBe(1);
    } finally {
      release.resolve();
      fixture.database.close();
    }
  });

  it('rejects stale and cross-project requests without creating a run, then accepts a valid retry', async () => {
    const fixture = setup(async (request) => {
      await complete(request, { outcome: 'answer_only', response: 'ok' });
      return { text: 'ok', usage };
    });
    try {
      const request = fixture.input('表单如何搭建');
      await expect(fixture.service.start({ ...request, baseWorkingVersion: 2 })).rejects.toThrow(
        '页面版本已变化',
      );
      await expect(
        fixture.service.start({ ...request, projectId: 'missing-project' }),
      ).rejects.toThrow('项目不存在');
      expect(fixture.runs.listActive()).toEqual([]);
      expect(fixture.calls()).toBe(0);
      expect(await fixture.run(request)).toMatchObject({ status: 'completed' });
    } finally {
      fixture.database.close();
    }
  });

  it('settles durable failure and events when execution setup unexpectedly rejects', async () => {
    const fixture = setup(async (request) => {
      await complete(request, { outcome: 'answer_only', response: 'ok' });
      return { text: 'ok', usage };
    });
    vi.spyOn(fixture.executor, 'execute').mockRejectedValueOnce(new Error('setup failed'));
    try {
      const started = await fixture.service.start(fixture.input('表单如何搭建'));
      expect(await started.completion).toMatchObject({ status: 'failed' });
      expect(fixture.runs.get(started.run.id)).toMatchObject({
        status: 'failed',
        errorCode: 'INTERNAL_ERROR',
      });
      const history = fixture.conversations.history(
        'project_test',
        'page_test',
        started.conversationId,
      );
      expect(history.find((message) => message.role === 'assistant')).toMatchObject({
        status: 'failed',
      });
      expect(fixture.events.isTerminal(started.run.id)).toBe(true);
      expect(fixture.calls()).toBe(0);
      const retry = {
        ...fixture.input('表单如何搭建', 'retry'),
        conversationId: started.conversationId,
        retryOfRunId: started.run.id,
      };
      expect(await fixture.run(retry)).toMatchObject({ status: 'completed' });
    } finally {
      fixture.database.close();
    }
  });

  it('cancels a queued run before the engine executes', async () => {
    const fixture = setup(async () => ({ text: 'unexpected', usage }));
    const execute = fixture.executor.execute.bind(fixture.executor);
    vi.spyOn(fixture.executor, 'execute').mockImplementationOnce(async (...args) => {
      await fixture.service.cancel(args[0].run.id, 'cancel-queued');
      return execute(...args);
    });
    try {
      const started = await fixture.service.start(fixture.input('表单如何搭建'));
      expect(await started.completion).toMatchObject({ status: 'cancelled' });
      expect(fixture.runs.get(started.run.id)?.status).toBe('cancelled');
      expect(fixture.calls()).toBe(0);
      expect(fixture.events.isTerminal(started.run.id)).toBe(true);
    } finally {
      fixture.database.close();
    }
  });
});
