import { CompletePageRunToolParametersSchema, type SchemaOperation } from '@origamix/shared';
import { Type } from '@sinclair/typebox';
import { nanoid } from 'nanoid';
import { invalid } from '../../errors';
import { AgentEngineError } from '../model/agent-engine';
import type { DiagnosticLogger } from '../../logging/logger';
import type { AgentEngineTool } from '../model/agent-engine';
import { hashOperations } from './operation-digest';

const parameters = Type.Object(
  {
    ...CompletePageRunToolParametersSchema.properties,
    workspaceVersion: Type.Optional(Type.Integer({ minimum: 1 })),
    validationId: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
  },
  { additionalProperties: false },
);

// Created once per Run. The captured validator and terminal tool share the same
// page, Working version and ID allocator. Never persist or accept a client batch by ID.
export const createPageSubmissionTools = (
  runId: string,
  validate: AgentEngineTool,
  complete: AgentEngineTool,
  logger?: DiagnosticLogger,
  workspaceVersion = () => 0,
): AgentEngineTool[] => {
  let attempts = 0;
  let blocked = false;
  let candidate: { id: string; operations: SchemaOperation[] } | undefined;
  const failures = new Map<string, unknown>();
  const issues = new Set<string>();
  const available = () => workspaceVersion() === 0 && attempts < 3 && !candidate;
  return [
    {
      ...validate,
      // The terminal tool already describes the full union. The validator still
      // checks every operation against that same strict schema on the server.
      parameters: Type.Object(
        {
          operations: Type.Array(
            Type.Object({ operation: Type.String() }, { additionalProperties: true }),
            {
              minItems: 1,
              maxItems: 200,
              description: '与 complete_page_run.operations 相同的完整操作列表',
            },
          ),
        },
        { additionalProperties: false },
      ),
      available,
      description:
        '可选预检，最多 3 次。仅在必要时检查完整 operations，不写入。通过后立即以 validationId 调用 complete_page_run。信息齐全时可直接终态提交。',
      execute: async (raw, signal) => {
        signal.throwIfAborted();
        if (!available()) {
          if (blocked)
            throw new AgentEngineError(
              'BUDGET_EXCEEDED',
              '重复调用已关闭的预检工具，请核对任务后重试',
            );
          blocked = true;
          throw invalid('预检已结束，请使用 complete_page_run 提交或说明阻塞原因');
        }
        attempts++;
        const digest = hashOperations(raw ?? null);
        const previous = failures.get(digest);
        if (previous) {
          logger?.info({ event: 'agent.preflight', runId, attempts, valid: false, repeated: true });
          return previous;
        }
        const input = structuredClone(raw);
        const result = (await validate.execute(input, signal)) as {
          valid: boolean;
          errors?: { code: string; path: string }[];
        };
        signal.throwIfAborted();
        const issue = result.errors?.[0];
        const key = issue && JSON.stringify([issue.code, issue.path]);
        const repeated = !!key && issues.has(key);
        if (key) issues.add(key);
        logger?.info({
          event: 'agent.preflight',
          runId,
          attempts,
          valid: result.valid,
          errorCode: issue?.code,
          repeated,
        });
        if (result.valid) {
          const { operations } = input as { operations: SchemaOperation[] };
          candidate = { id: nanoid(), operations };
          return {
            ...result,
            validationId: candidate.id,
            operationCount: operations.length,
            instruction:
              '立即调用 complete_page_run，传 outcome=apply_changes、此 validationId 和 response，省略 operations。',
          };
        }
        const feedback = {
          ...result,
          instruction: repeated
            ? '同一位置重复报错，请核实相关物料协议并修正，禁止重复提交相同内容。'
            : '请根据错误修正完整批次，优先直接提交。',
        };
        failures.set(digest, feedback);
        return feedback;
      },
    },
    {
      ...complete,
      pageTerminal: true,
      parameters,
      resolveInput: (raw) => {
        if (!raw || typeof raw !== 'object' || !('validationId' in raw)) return raw;
        const { validationId, ...rest } = raw;
        if (
          workspaceVersion() !== 0 ||
          !candidate ||
          validationId !== candidate.id ||
          'operations' in rest ||
          !('outcome' in rest) ||
          rest.outcome !== 'apply_changes'
        )
          throw invalid('validationId 无效，必须使用本轮预检返回的 ID，且不能同时传入 operations');
        return { ...rest, operations: structuredClone(candidate.operations) };
      },
    },
  ];
};
