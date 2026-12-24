import { DEFAULT_AGENT_RUN_BUDGET, RunBudgetController } from '@/agent/model/run-budget';
import { Type } from '@sinclair/typebox';
import { describe, expect, it, vi } from 'vitest';
import type { RunBudget } from '@origamix/shared';
import {
  AgentToolRegistry,
  createDefaultAgentToolEntries,
  type ToolAuditEvent,
} from '@/agent/tools/registry';

const budget: RunBudget = {
  maxModelCalls: 1,
  maxToolCalls: 1,
  maxOutputTokens: 10,
  maxDurationMs: 10_000,
  maxSchemaBytes: 100,
  maxRepairAttempts: 1,
};

const registry = () => {
  const value = new AgentToolRegistry();
  value.register({
    tool: {
      name: 'complete_page_run',
      description: 'write',
      parameters: Type.Object({}),
      execute: async () => ({ revisionId: 'revision_test' }),
    },
    policy: {
      toolName: 'complete_page_run',
      scope: 'page_write',
      risk: 'low',
      requiresConfirmation: false,
    },
  });
  return value;
};

describe('Agent tool policy and budget', () => {
  it('stops consecutive and interleaved document loops without blocking submission', async () => {
    const value = registry();
    const search = vi.fn(async (input: unknown) => input);
    for (const entry of createDefaultAgentToolEntries(
      ['search_product_docs', 'get_page_context'].map((name) => ({
        name,
        parameters: Type.Object({}),
        description: name,
        execute: search,
      })),
    ))
      value.register(entry);
    const [finish, docs, context] = value.toolsForRun({
      runId: 'test',
      budget: new RunBudgetController(DEFAULT_AGENT_RUN_BUDGET),
      audit: () => undefined,
    });
    const signal = new AbortController().signal;
    for (let i = 0; i < 3; i++) await docs!.execute({ i }, signal);
    expect(docs!.available!()).toBe(false);
    await expect(docs!.execute({}, signal)).rejects.toMatchObject({ statusCode: 422 });
    await context!.execute({ page: 1 }, signal);
    for (let i = 3; i < 5; i++) await docs!.execute({ i }, signal);
    await context!.execute({ page: 2 }, signal);
    expect(docs!.available!()).toBe(false);
    expect(search).toHaveBeenCalledTimes(7);
    await expect(finish!.execute({}, signal)).resolves.toBeDefined();
  });

  it('rejects forged names and audits an allowed call', async () => {
    const value = registry();
    const tracker = new RunBudgetController(budget);
    expect(() =>
      value.toolsForRun({
        runId: 'run_test',
        budget: tracker,
        requestedToolNames: ['shell'],
        audit: () => undefined,
      }),
    ).toThrowError(expect.objectContaining({ code: 'POLICY_DENIED' }));
    const audit: ToolAuditEvent[] = [];
    const [tool] = value.toolsForRun({
      runId: 'run_test',
      budget: tracker,
      audit: (event) => {
        audit.push(event);
      },
    });
    await tool!.execute(
      {
        operations: [
          { operation: 'updateElementProps', elementId: 'secret', set: { text: '私密' } },
        ],
      },
      new AbortController().signal,
    );
    expect(audit.map((event) => event.phase)).toEqual(['started', 'completed']);
    expect(audit[1]).toMatchObject({
      operationCount: 1,
      operationTypeCounts: { updateElementProps: 1 },
    });
    expect(JSON.stringify(audit)).not.toContain('私密');
    await expect(tool!.execute({}, new AbortController().signal)).rejects.toMatchObject({
      code: 'POLICY_DENIED',
    });
  });

  it('allows the observed patient-list workload beyond ten minutes but enforces the new deadline', () => {
    vi.useFakeTimers();
    try {
      const tracker = new RunBudgetController(DEFAULT_AGENT_RUN_BUDGET);
      for (let turn = 0; turn < 15; turn++) {
        tracker.beforeRequest(106_924, 160_000, 32_000);
        tracker.recordUsage({ inputTokens: 41_078, outputTokens: 2_499 });
      }
      vi.advanceTimersByTime(601_000);
      expect(tracker.beforeRequest(110_000, 160_000, 32_000)).toBe(32_000);
      tracker.recordUsage({ inputTokens: 60_000, outputTokens: 3_000 });
      vi.advanceTimersByTime(300_000);
      expect(() => tracker.beforeRequest(100, 160_000, 32_000)).toThrow('运行时长');
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    [128_000, 102_400, 25_600],
    [256_000, 204_800, 51_200],
    [1_000_000, 800_000, 96_000],
    [2_000_000, 1_600_000, 96_000],
  ])('reserves output space in a %i-token context', (window, limit, output) => {
    const tracker = new RunBudgetController(DEFAULT_AGENT_RUN_BUDGET);
    expect(() => tracker.beforeRequest(limit + 1, window, 384_000)).toThrow('单次输入');
    expect(tracker.beforeRequest(limit, window, 384_000)).toBe(output);
    tracker.recordUsage({ inputTokens: limit, outputTokens: output });
    expect(tracker.beforeRequest(100, window, 8192)).toBe(8192);
  });

  it('enforces model, output, and repair budgets', () => {
    const configured = new RunBudgetController({ ...DEFAULT_AGENT_RUN_BUDGET, maxModelCalls: 1 });
    configured.beforeRequest(100, 100000, 16000);
    configured.recordUsage({ inputTokens: 100, outputTokens: 1 });
    expect(() => configured.beforeRequest(100, 100000, 16000)).toThrow('模型调用次数');

    const tracker = new RunBudgetController(budget);
    tracker.consumeModelCall();
    expect(() => tracker.consumeModelCall()).toThrowError(
      expect.objectContaining({ code: 'BUDGET_EXCEEDED' }),
    );
    expect(() => tracker.recordOutputTokens(11)).toThrowError(
      expect.objectContaining({ code: 'BUDGET_EXCEEDED' }),
    );
    tracker.consumeRepair();
    expect(() => tracker.consumeRepair()).toThrowError(
      expect.objectContaining({ code: 'BUDGET_EXCEEDED' }),
    );
    const tokens = new RunBudgetController({
      ...budget,
      maxModelCalls: 4,
      maxInputTokens: 12,
      maxRequestInputTokens: 8,
      maxRequestOutputTokens: 8,
      maxTotalTokens: 20,
    });
    expect(() => tokens.beforeRequest(9, 100, 100)).toThrow('单次输入');
    expect(tokens.beforeRequest(6, 100, 100)).toBe(8);
    tokens.recordUsage({ inputTokens: 6, outputTokens: 4 });
    expect(() => tokens.beforeRequest(7, 100, 100)).toThrow('累计输入');
    expect(tokens.beforeRequest(6, 100, 100)).toBe(4);
    expect(() => tokens.recordUsage({ inputTokens: 6, outputTokens: 5 })).toThrow('累计 Token');
  });

  it('maps only the fixed domain whitelist to policies', () => {
    const read = createDefaultAgentToolEntries([
      {
        name: 'get_page_context',
        description: 'read',
        parameters: Type.Object({}),
        execute: async () => ({}),
      },
    ]);
    expect(read[0]?.policy.scope).toBe('read');
    expect(() =>
      createDefaultAgentToolEntries([
        {
          name: 'unregistered_write_tool',
          description: 'unregistered model-visible write',
          parameters: Type.Object({}),
          execute: async () => ({}),
        },
      ]),
    ).toThrowError(expect.objectContaining({ code: 'POLICY_DENIED' }));
    expect(() =>
      createDefaultAgentToolEntries([
        {
          name: 'shell',
          description: 'forged',
          parameters: Type.Object({}),
          execute: async () => ({}),
        },
      ]),
    ).toThrowError(expect.objectContaining({ code: 'POLICY_DENIED' }));
  });
});
