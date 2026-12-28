import { canonicalToolName, providerTools } from './page-provider-tools';
import { createRequestLifetime } from './request-lifetime';
import { compactToolHistory } from '../context/compact-tool-history';
import { Agent, type AgentTool } from '@earendil-works/pi-agent-core';
import type { Model, StreamFunction } from '@earendil-works/pi-ai';
import type { SimpleStreamOptions } from '@earendil-works/pi-ai';
import { normalizeContext } from '@earendil-works/pi-ai';
import { measureInputContext } from '../context/input-token-estimate';
import { subscribeModelEvents } from './pi-agent-events';
import {
  AgentEngineError,
  getAgentModel,
  requireModelCapability,
  type AgentEngine,
  type AgentEngineEvent,
  type AgentEngineRequest,
  type AgentEngineResult,
  type AgentEngineTool,
} from './agent-engine';

type PiStream = StreamFunction<string, SimpleStreamOptions>;

export interface PiAgentEngineOptions {
  resolveModel: (provider: string, model: string) => Model<string> | undefined;
  stream: PiStream;
  getCredential: (provider: string) => Promise<string | undefined>;
}

const prepareTurnContext = (
  request: AgentEngineRequest,
  context: Parameters<PiStream>[1],
  contextWindow: number,
) => {
  const remainingCalls = request.budget?.remainingModelCalls?.();
  const unavailable = new Set(
    request.tools?.filter((tool) => tool.available && !tool.available()).map((tool) => tool.name),
  );
  const hint = request.budget?.remainingHint?.() ?? '';
  const page = !request.tools?.some((tool) => tool.name === 'submit_project_plan');
  const projectHint = '请在预算内完成项目规划，禁止重复查询。';
  const estimate = measureInputContext(context).estimatedInputTokens;
  const usageRatio = estimate / contextWindow;
  const staged = request.tools?.some((tool) => tool.pageTerminal);
  const results = context.messages.filter((message) => message.role === 'toolResult');
  const repair = results.some(
    (result) => result.isError && canonicalToolName(result.toolName) === 'complete_page_run',
  );
  const building = results.some((result) =>
    [
      'allocate_element_ids',
      'prepare_block',
      'apply_page_operations',
      'validate_page_operations',
    ].includes(result.toolName),
  );
  const phase = repair ? '修复' : building ? '构建' : results.length ? '能力确认' : '需求确认';
  const pageHint =
    !results.some((r) => r.toolName === 'apply_page_operations') &&
    unavailable.has('validate_page_operations') &&
    (!staged || results.length > 0)
      ? '预检已结束，不得再次调用。已获得 validationId 则立即提交，已保留分批结果则按最新 workspaceVersion 续做。'
      : '';
  if (staged) {
    const hide = (name: string) => {
      if (request.tools?.some((tool) => tool.name === name)) unavailable.add(name);
    };
    if (!results.length) {
      for (const name of [
        'allocate_element_ids',
        'generate_component_draft',
        'prepare_block',
        'validate_page_operations',
        'get_material_manifest',
        'get_flow_node_manifest',
      ])
        hide(name);
    }
    if (building || repair || estimate >= 32000 || (remainingCalls ?? 0) <= 3)
      hide('search_product_docs');
  }
  const guidance = staged
    ? '当前阶段：' +
      phase +
      '。关键业务条件或目标范围不明时立即 request_clarification。新增组件先批量查必要能力，确认后批量分配 ID 或准备模块。仅回答用 finish_page_run。' +
      (unavailable.has('search_product_docs') ? '文档探索已结束，复用已读结果。' : '')
    : '';
  const windowHint =
    usageRatio >= 0.7 ? '上下文即将达到输入上限，请停止可选读取，优先提交或澄清。' : '';
  return remainingCalls === undefined
    ? context
    : normalizeContext({
        ...context,
        messages: [
          ...compactToolHistory(context.messages, usageRatio, estimate),
          {
            role: 'system',
            ...(unavailable.size
              ? { toolsRemoved: [...unavailable].map((name) => ({ name })) }
              : {}),
            content: `本 Run 剩余模型请求 ${remainingCalls} 次（包含当前响应），不是工具调用次数。${hint}${guidance}${windowHint}${page ? pageHint + (remainingCalls <= 3 ? '已进入提交与修复预留轮次：优先提交，避免重复预检。' : '合并独立只读调用，复用已读信息，至少预留 3 次模型请求用于提交和修复。') + '缺少必要信息时使用终态工具澄清，不得猜测或跳过校验。' : projectHint}`,
            timestamp: Date.now(),
          },
        ],
      });
};

const normalizeError = (error: unknown, timedOut: boolean, aborted: boolean): AgentEngineError => {
  if (timedOut) return new AgentEngineError('TIMEOUT', '模型请求超时', true);
  if (error instanceof AgentEngineError) return error;
  if (aborted) return new AgentEngineError('CANCELLED', '模型请求已取消');
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  // Some providers use 429 for both exhausted credits and temporary throttling.
  if (
    /insufficient[_. -]?balance|balance[_. -]?insufficient|arrearage|credits? (?:exhausted|depleted)|credit balance|余额不足|欠费|\b402\b/.test(
      message,
    )
  )
    return new AgentEngineError(
      'INSUFFICIENT_BALANCE',
      '模型账户余额不足，请充值或手动切换服务商后继续。',
    );
  if (
    /insufficient[_. -]?quota|quota[_. -]?(?:exceeded|exhausted|depleted)|exceeded your current quota|free[_. -]?tier[_. -]?only|free[_. -]?quota|billing[_. -]?hard[_. -]?limit|额度(?:已)?(?:耗尽|用完|不足)|配额(?:已)?(?:耗尽|用完|不足)/.test(
      message,
    )
  )
    return new AgentEngineError(
      'QUOTA_EXHAUSTED',
      '模型可用额度已用完，请切换模型或在额度恢复后重试。',
    );
  if (/rate[_. -]?limit|too many requests|\b429\b|throttl/.test(message)) {
    return new AgentEngineError('RATE_LIMITED', '模型请求频率受限，请稍后重试。', true);
  }
  if (
    message.includes('401') ||
    message.includes('403') ||
    message.includes('unauthorized') ||
    message.includes('authentication') ||
    message.includes('invalid api key')
  ) {
    return new AgentEngineError('PROVIDER_ERROR', '模型 API Key 无效或已失效');
  }
  if (
    message.includes('fetch failed') ||
    message.includes('network') ||
    message.includes('econn') ||
    message.includes('enotfound') ||
    message.includes('socket') ||
    message.includes('connection')
  ) {
    return new AgentEngineError('PROVIDER_ERROR', '无法连接模型供应商，请检查网络后重试', true);
  }
  if (
    message.includes('400') ||
    message.includes('bad request') ||
    message.includes('invalid_request_error') ||
    (message.includes('invalid') && message.includes('schema'))
  ) {
    return new AgentEngineError(
      'PROVIDER_ERROR',
      '模型供应商拒绝了 Agent 请求参数，请检查模型与工具协议兼容性',
    );
  }
  return new AgentEngineError('PROVIDER_ERROR', '模型服务暂时不可用，请稍后重试', true);
};

const adaptTool = (
  tool: AgentEngineTool,
  onTerminalDecision: () => void,
  onFatal: (error: AgentEngineError) => void,
): AgentTool => {
  return {
    name: tool.name,
    label: tool.name,
    description: tool.description,
    parameters: tool.parameters,
    execute: async (_toolCallId, input, signal) => {
      let result: unknown;
      try {
        result = await tool.execute(input, signal ?? new AbortController().signal);
      } catch (error) {
        if (
          error instanceof AgentEngineError &&
          (error.code === 'API_CONTRACT_CHANGED' ||
            error.code === 'BUDGET_EXCEEDED' ||
            error.code === 'WORKING_COMMIT_UNCONFIRMED')
        )
          onFatal(error);
        throw error;
      }
      if (canonicalToolName(tool.name) === 'complete_page_run') onTerminalDecision();
      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        details: result,
      };
    },
  };
};

export class PiAgentEngine implements AgentEngine {
  constructor(private readonly options: PiAgentEngineOptions) {}

  async run(request: AgentEngineRequest): Promise<AgentEngineResult> {
    if (request.signal?.aborted)
      throw request.signal.reason instanceof AgentEngineError
        ? request.signal.reason
        : new AgentEngineError('CANCELLED', '模型请求已取消');
    const definition = getAgentModel(request.modelId);
    requireModelCapability(definition, 'streaming');
    requireModelCapability(definition, 'abort');
    if (request.tools?.length) requireModelCapability(definition, 'tools');
    const model = this.options.resolveModel(definition.provider, definition.model);
    if (!model) throw new AgentEngineError('MODEL_NOT_FOUND', '所选模型不可用');
    const credential = await this.options.getCredential(definition.provider);
    if (request.signal?.aborted)
      throw request.signal.reason instanceof AgentEngineError
        ? request.signal.reason
        : new AgentEngineError('CANCELLED', '模型请求已取消');
    if (!credential) throw new AgentEngineError('PROVIDER_ERROR', '请先在设置中配置模型 API Key');

    const lifetime = createRequestLifetime();
    const { signal } = lifetime;
    const emit = async (event: AgentEngineEvent) => request.onEvent?.(event);
    let terminalDecisionCompleted = false;
    let fatalRunError: AgentEngineError | undefined;
    const turn = {
      outputCap: 16000,
      inputReservation: 0,
      streamedBytes: 0,
      inputMetrics: undefined as ReturnType<typeof measureInputContext> | undefined,
      requestStartedAt: 0,
    };
    const onFatal = (error: AgentEngineError) => {
      fatalRunError ??= error;
      lifetime.abort(error);
    };

    const agent = new Agent({
      initialState: {
        systemPrompt: request.systemPrompt,
        model,
        tools: request.tools?.flatMap(providerTools).map((tool) =>
          adaptTool(
            tool,
            () => {
              terminalDecisionCompleted = true;
            },
            onFatal,
          ),
        ),
      },
      streamFn: (currentModel, context, options) => {
        try {
          if (fatalRunError) throw fatalRunError;
          if (signal.aborted) throw new AgentEngineError('CANCELLED', '模型请求已取消');
          const requestContext = prepareTurnContext(request, context, currentModel.contextWindow);
          turn.inputMetrics = measureInputContext(requestContext);
          turn.inputReservation = turn.inputMetrics.estimatedInputTokens;
          turn.outputCap =
            request.budget?.beforeRequest(
              turn.inputReservation,
              currentModel.contextWindow,
              currentModel.maxTokens,
            ) ?? Math.min(16_000, currentModel.maxTokens);
          turn.streamedBytes = 0;
          turn.requestStartedAt = Date.now();
          lifetime.watchStream();
          return this.options.stream(currentModel, requestContext, {
            ...options,
            signal,
            maxRetries: 0,
            maxTokens: Math.min(options?.maxTokens ?? turn.outputCap, turn.outputCap),
          });
        } catch (error) {
          if (error instanceof AgentEngineError && error.code === 'BUDGET_EXCEEDED') onFatal(error);
          throw error;
        }
      },
      getApiKey: async (provider) =>
        provider === definition.provider ? credential : this.options.getCredential(provider),
      toolExecution: 'sequential',
      beforeToolCall: async ({ assistantMessage }) => {
        if (fatalRunError) throw fatalRunError;
        if (signal.aborted) throw new AgentEngineError('CANCELLED', '模型请求已取消');
        const writeCalls = assistantMessage.content.filter(
          (entry) =>
            entry.type === 'toolCall' && canonicalToolName(entry.name) === 'complete_page_run',
        );
        if (writeCalls.length > 1) {
          return {
            block: true,
            reason: '一次页面请求只能提交一个终态，请合并完整结果后重试。',
          };
        }
        return undefined;
      },
      finishTurn: ({ message }) => {
        if (message.stopReason === 'error' || message.stopReason === 'aborted') return;
        return terminalDecisionCompleted ? { action: 'end' } : undefined;
      },
    });
    const events = subscribeModelEvents(agent, request, lifetime, turn, onFatal);
    const stop = lifetime.start(request, () => agent.abort());
    try {
      signal.throwIfAborted();
      await agent.prompt(request.prompt);
      const { text, usage } = await events.drain();
      if (signal.aborted) throw signal.reason;
      const result = { text, usage, budgetTracked: Boolean(request.budget) };
      await emit({ type: 'completed', ...result });
      return result;
    } catch (error) {
      const reason = signal.reason instanceof AgentEngineError ? signal.reason : error;
      const normalized =
        fatalRunError ??
        normalizeError(reason, lifetime.timedOut, signal.aborted && !lifetime.timedOut);
      try {
        await emit({ type: 'failed', error: normalized });
      } catch {
        // A UI/event listener must not replace the normalized run failure.
      }
      throw normalized;
    } finally {
      stop();
      await events.close();
    }
  }
}
