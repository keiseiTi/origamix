import { createExplorationGuard } from './exploration-guard';
import type { ToolPolicy } from '@origamix/shared';
import { hashOperations } from './operation-digest';
import {
  AgentEngineError,
  AgentToolValidationError,
  type AgentEngineTool,
} from '../model/agent-engine';
import { ApiError } from '../../errors';

export interface ToolAuditEvent {
  runId: string;
  toolName: string;
  phase: 'started' | 'completed' | 'failed' | 'denied';
  occurredAt: string;
  durationMs: number;
  safeErrorCode?: string;
  operationCount?: number;
  operationTypeCounts?: Record<string, number>;
  operationDigest?: string;
}

const operationEvidence = (toolName: string, args: unknown) => {
  if (
    !['complete_page_run', 'apply_page_operations', 'validate_page_operations'].includes(
      toolName,
    ) ||
    !args ||
    typeof args !== 'object'
  )
    return {};
  const operations = (args as { operations?: unknown }).operations;
  if (!Array.isArray(operations)) return {};
  const operationTypeCounts = operations.reduce<Record<string, number>>((counts, item) => {
    const type =
      item &&
      typeof item === 'object' &&
      typeof (item as { operation?: unknown }).operation === 'string'
        ? String((item as { operation: string }).operation)
        : 'unknown';
    counts[type] = (counts[type] ?? 0) + 1;
    return counts;
  }, {});
  return {
    operationCount: operations.length,
    operationTypeCounts,
    operationDigest: hashOperations(operations),
  };
};

const safeToolErrorCode = (error: unknown): string => {
  if (error instanceof AgentToolValidationError) {
    const code = error.feedback.errors[0]?.code;
    if (code === 'WORKING_VERSION_CONFLICT' || code === 'INVALID_TOOL_INPUT') return code;
    return 'INVALID_OPERATION_BATCH';
  }
  if (error instanceof AgentEngineError) return error.code;
  if (error instanceof ApiError) {
    if (error.statusCode === 409) return 'WORKING_VERSION_CONFLICT';
    if (error.statusCode === 422) return 'INVALID_TOOL_INPUT';
    if (error.statusCode === 404) return 'PAGE_NOT_FOUND';
  }
  return 'TOOL_ERROR';
};

export interface RegisteredAgentTool {
  tool: AgentEngineTool;
  policy: ToolPolicy;
}

const READ_TOOL_NAMES = new Set([
  'prepare_block',
  'allocate_element_ids',
  'get_page_context',
  'get_schema_outline',
  'get_schema_fragment',
  'search_project_apis',
  'get_project_api_contracts',
  'search_materials',
  'get_material_manifest',
  'get_flow_node_manifest',
  'get_event_flow',
  'get_page_logic_context',
  'search_product_docs',
  'validate_page_operations',
  'get_capability_manifests',
  'get_page_diagnostics',
]);

export const createDefaultAgentToolEntries = (
  tools: readonly AgentEngineTool[],
): RegisteredAgentTool[] => {
  return tools.map((tool) => {
    if (tool.name === 'generate_component_draft')
      return {
        tool,
        policy: {
          toolName: tool.name,
          scope: 'page_write',
          risk: 'medium',
          requiresConfirmation: false,
        },
      };
    if (READ_TOOL_NAMES.has(tool.name)) {
      return {
        tool,
        policy: {
          toolName: tool.name,
          scope: 'read',
          risk: 'low',
          requiresConfirmation: false,
        },
      };
    }
    if (['complete_page_run', 'apply_page_operations'].includes(tool.name)) {
      return {
        tool,
        policy: {
          toolName: tool.name,
          scope: 'page_write',
          risk: 'low',
          requiresConfirmation: false,
        },
      };
    }
    throw new AgentEngineError('POLICY_DENIED', '工具不在领域白名单中');
  });
};

export class AgentToolRegistry {
  private readonly entries = new Map<string, RegisteredAgentTool>();

  register(entry: RegisteredAgentTool): void {
    if (this.entries.has(entry.tool.name)) throw new Error(`工具已注册：${entry.tool.name}`);
    if (entry.policy.toolName !== entry.tool.name) throw new Error('工具策略名称不匹配');
    this.entries.set(entry.tool.name, entry);
  }

  toolsForRun(input: {
    runId: string;
    budget: { consumeToolCall: () => void };
    requestedToolNames?: readonly string[];
    confirmedToolNames?: readonly string[];
    audit: (event: ToolAuditEvent) => void | Promise<void>;
  }): AgentEngineTool[] {
    const guard = createExplorationGuard();
    let terminalAccepted = false;
    const requested =
      input.requestedToolNames ?? [...this.entries.values()].map((entry) => entry.tool.name);
    return requested.map((name) => {
      const entry = this.entries.get(name);
      if (!entry) throw new AgentEngineError('POLICY_DENIED', '请求包含未授权工具');
      if (entry.policy.requiresConfirmation && !input.confirmedToolNames?.includes(name)) {
        void Promise.resolve(
          input.audit({
            runId: input.runId,
            toolName: name,
            phase: 'denied',
            occurredAt: new Date().toISOString(),
            durationMs: 0,
            safeErrorCode: 'CONFIRMATION_REQUIRED',
          }),
        ).catch(() => undefined);
        throw new AgentEngineError('POLICY_DENIED', '该工具需要用户确认后才能执行');
      }
      return {
        ...entry.tool,
        available: () => guard.available(name) && (entry.tool.available?.() ?? true),
        execute: async (args, signal) => {
          if (terminalAccepted) {
            throw new AgentEngineError('POLICY_DENIED', 'Agent Run 已提交终态');
          }
          input.budget.consumeToolCall();
          const startedAt = Date.now();
          let evidence = operationEvidence(name, args);
          await input.audit({
            runId: input.runId,
            toolName: name,
            phase: 'started',
            occurredAt: new Date().toISOString(),
            durationMs: 0,
            ...evidence,
          });
          try {
            guard.begin(name);
            const resolved = entry.tool.resolveInput ? entry.tool.resolveInput(args) : args;
            if (resolved !== args) evidence = operationEvidence(name, resolved);
            const result = await entry.tool.execute(resolved, signal);
            guard.success(name, result);
            if (['complete_page_run', 'generate_component_draft'].includes(name))
              terminalAccepted = true;
            await input.audit({
              runId: input.runId,
              toolName: name,
              phase: 'completed',
              occurredAt: new Date().toISOString(),
              durationMs: Date.now() - startedAt,
              ...evidence,
            });
            return result;
          } catch (error) {
            const code = safeToolErrorCode(error);
            await input.audit({
              runId: input.runId,
              toolName: name,
              phase: 'failed',
              occurredAt: new Date().toISOString(),
              durationMs: Date.now() - startedAt,
              safeErrorCode: code,
              ...evidence,
            });
            guard.failure(name, code);
            throw error;
          }
        },
      };
    });
  }
}
