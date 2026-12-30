import type { TSchema } from '@sinclair/typebox';
import { modelProviders } from './pi-runtime';

export const DEEPSEEK_FLASH_MODEL_ID = 'deepseek/deepseek-flash' as const;
export const FAKE_MODEL_ID = 'fake/deterministic' as const;

export type AgentEngineErrorCode =
  | 'MODEL_NOT_FOUND'
  | 'CAPABILITY_UNSUPPORTED'
  | 'PROVIDER_ERROR'
  | 'QUOTA_EXHAUSTED'
  | 'INSUFFICIENT_BALANCE'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'CANCELLED'
  | 'BUDGET_EXCEEDED'
  | 'POLICY_DENIED'
  | 'MISSING_TERMINAL_DECISION'
  | 'SCHEMA_VALIDATION_EXCEEDED'
  | 'API_CONTRACT_CHANGED'
  | 'WORKING_VERSION_CONFLICT'
  | 'WORKING_COMMIT_UNCONFIRMED'
  | 'TOOL_ERROR';

export class AgentEngineError extends Error {
  constructor(
    readonly code: AgentEngineErrorCode,
    safeMessage: string,
    readonly retryable = false,
  ) {
    super(safeMessage);
    this.name = 'AgentEngineError';
  }
}

export const workingCommitUnconfirmed = () =>
  new AgentEngineError(
    'WORKING_COMMIT_UNCONFIRMED',
    '草稿提交结果尚未确认，请查看当前草稿。服务重启时会重新核对结果。',
  );

export interface AgentModelDefinition {
  id: string;
  provider: string;
  model: string;
  capabilities: {
    streaming: boolean;
    tools: boolean;
    abort: boolean;
  };
}

const models = new Map<string, AgentModelDefinition>([
  [
    FAKE_MODEL_ID,
    {
      id: FAKE_MODEL_ID,
      provider: 'fake',
      model: 'deterministic',
      capabilities: { streaming: true, tools: true, abort: true },
    },
  ],
  ...modelProviders.flatMap(({ id: provider, models }) =>
    models.map(({ id: model }): [string, AgentModelDefinition] => {
      const id = `${provider}/${model}`;
      return [
        id,
        { id, provider, model, capabilities: { streaming: true, tools: true, abort: true } },
      ];
    }),
  ),
]);

export const getAgentModel = (modelId: string): AgentModelDefinition => {
  const model = models.get(modelId);
  if (!model && /^custom-[a-f0-9]{32}\/[a-zA-Z0-9_][a-zA-Z0-9_.:/@-]{0,127}$/.test(modelId)) {
    const separator = modelId.indexOf('/');
    return {
      id: modelId,
      provider: modelId.slice(0, separator),
      model: modelId.slice(separator + 1),
      capabilities: { streaming: true, tools: true, abort: true },
    };
  }
  if (!model) throw new AgentEngineError('MODEL_NOT_FOUND', '所选模型不可用');
  return model;
};

export const requireModelCapability = (
  model: AgentModelDefinition,
  capability: keyof AgentModelDefinition['capabilities'],
): void => {
  if (!model.capabilities[capability]) {
    throw new AgentEngineError('CAPABILITY_UNSUPPORTED', '所选模型不支持此能力');
  }
};

export interface AgentEngineTool {
  name: string;
  description: string;
  parameters: TSchema;
  pageTerminal?: boolean;
  available?: () => boolean;
  resolveInput?: (input: unknown) => unknown;
  execute: (input: unknown, signal: AbortSignal) => Promise<unknown>;
}

export interface PageRunRepairFeedback {
  kind: 'page_run_validation';
  baseWorkingVersion: number;
  retryable: boolean;
  errors: readonly { code: string; path: string; message: string; operationIndex?: number }[];
  instruction: string;
}

/** JSON survives provider tool-error adaptation; the full batch stays in Run memory only. */
export class AgentToolValidationError extends Error {
  constructor(readonly feedback: PageRunRepairFeedback) {
    super(JSON.stringify(feedback));
    this.name = 'AgentToolValidationError';
  }
}

export type AgentEngineEvent =
  | { type: 'model_usage'; metrics: AgentModelUsageMetrics }
  | { type: 'text_delta'; delta: string }
  | { type: 'tool_start'; toolCallId: string; toolName: string; input: unknown }
  | { type: 'tool_end'; toolCallId: string; toolName: string; result: unknown; isError: boolean }
  | { type: 'completed'; text: string; usage: AgentEngineUsage }
  | { type: 'failed'; error: AgentEngineError };

/** Request counters and model identity only: never includes prompt, arguments or provider errors. */
export interface AgentModelUsageMetrics {
  responseModel?: string;
  estimatedInputTokens: number;
  inputBytes: number;
  systemBytes: number;
  toolDefinitionBytes: number;
  userBytes: number;
  assistantBytes: number;
  toolResultBytes: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  inputUsageEstimated: boolean;
  outputUsageEstimated: boolean;
  durationMs: number;
  toolCalls: number;
  repeatedToolCalls: number;
}

export interface AgentEngineUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface AgentEngineRequest {
  budget?: {
    remainingModelCalls?: () => number;
    remainingHint?: () => string;
    beforeRequest: (
      estimatedInputTokens: number,
      contextWindow: number,
      providerMaxOutput: number,
    ) => number;
    recordUsage: (usage: AgentEngineUsage) => void;
  };
  modelId: string;
  systemPrompt: string;
  prompt: string;
  tools?: AgentEngineTool[];
  signal?: AbortSignal;
  timeoutMs?: number;
  onEvent?: (event: AgentEngineEvent) => void | Promise<void>;
}

export interface AgentEngineResult {
  budgetTracked?: boolean;
  text: string;
  usage: AgentEngineUsage;
}

export interface AgentEngine {
  run(request: AgentEngineRequest): Promise<AgentEngineResult>;
}
