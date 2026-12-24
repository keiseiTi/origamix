import { canonicalToolName } from './page-provider-tools';
import { createHash } from 'node:crypto';
import type { Agent } from '@earendil-works/pi-agent-core';
import type { AssistantMessage } from '@earendil-works/pi-ai';
import { AgentEngineError, type AgentEngineRequest, type AgentEngineEvent } from './agent-engine';
import type { createRequestLifetime } from './request-lifetime';
import type { measureInputContext } from '../context/input-token-estimate';

type TurnMetrics = {
  inputReservation: number;
  inputMetrics: ReturnType<typeof measureInputContext> | undefined;
  outputCap: number;
  requestStartedAt: number;
  streamedBytes: number;
};
export const subscribeModelEvents = (
  agent: Agent,
  request: AgentEngineRequest,
  lifetime: ReturnType<typeof createRequestLifetime>,
  turn: TurnMetrics,
  onFatal: (error: AgentEngineError) => void,
) => {
  const { signal } = lifetime;
  const emit = async (event: AgentEngineEvent) => request.onEvent?.(event);
  const seenToolCalls = new Set<string>();
  let text = '';
  const usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  const recordTurn = async (message: AssistantMessage) => {
    const { inputReservation, inputMetrics, outputCap, requestStartedAt } = turn;
    const contentBytes = Buffer.byteLength(JSON.stringify(message.content), 'utf8');
    const piUsage = message.usage;
    const turnUsage = {
      inputTokens: piUsage.input + piUsage.cacheRead + piUsage.cacheWrite || inputReservation,
      outputTokens: piUsage.output || contentBytes,
      totalTokens: 0,
    };
    turnUsage.totalTokens = turnUsage.inputTokens + turnUsage.outputTokens;
    usage.inputTokens += turnUsage.inputTokens;
    usage.outputTokens += turnUsage.outputTokens;
    usage.totalTokens += turnUsage.totalTokens;
    const calls = message.content.filter((entry) => entry.type === 'toolCall');
    let repeatedToolCalls = 0;
    for (const call of calls) {
      const key = createHash('sha256')
        .update(JSON.stringify([call.name, call.arguments]))
        .digest('hex');
      if (seenToolCalls.has(key)) repeatedToolCalls += 1;
      seenToolCalls.add(key);
    }
    if (inputMetrics)
      await emit({
        type: 'model_usage',
        metrics: {
          ...inputMetrics,
          ...(/^[a-zA-Z0-9._:/-]{1,128}$/.test(message.model)
            ? { responseModel: message.model }
            : {}),
          inputTokens: turnUsage.inputTokens,
          outputTokens: turnUsage.outputTokens,
          cacheReadTokens: piUsage.cacheRead,
          cacheWriteTokens: piUsage.cacheWrite,
          inputUsageEstimated: !(piUsage.input + piUsage.cacheRead + piUsage.cacheWrite),
          outputUsageEstimated: !piUsage.output,
          durationMs: Date.now() - requestStartedAt,
          toolCalls: calls.length,
          repeatedToolCalls,
        },
      });
    request.budget?.recordUsage(turnUsage);
    if (contentBytes > outputCap * 4 + 4096)
      throw new AgentEngineError('BUDGET_EXCEEDED', '模型输出体积超过安全预算');

    if (message.stopReason === 'error') throw new Error(message.errorMessage);
  };
  let eventProcessingError: unknown;
  let eventQueue = Promise.resolve();
  const unsubscribe = agent.subscribe((event) => {
    if (event.type === 'message_update') lifetime.refreshStream();
    if (event.type === 'message_end' && event.message.role === 'assistant') lifetime.stopWatching();
    eventQueue = eventQueue.then(async () => {
      try {
        if (signal.aborted) agent.abort();
        if (event.type === 'message_update') {
          const delta = event.assistantMessageEvent;
          if ('delta' in delta && typeof delta.delta === 'string')
            turn.streamedBytes += Buffer.byteLength(delta.delta, 'utf8');
          if (turn.streamedBytes > turn.outputCap * 4 + 4096)
            throw new AgentEngineError('BUDGET_EXCEEDED', '模型流式输出体积超过安全预算');
        }
        if (event.type === 'message_update' && event.assistantMessageEvent.type === 'text_delta') {
          text += event.assistantMessageEvent.delta;
          await emit({ type: 'text_delta', delta: event.assistantMessageEvent.delta });
        } else if (event.type === 'tool_execution_start') {
          await emit({
            type: 'tool_start',
            toolCallId: event.toolCallId,
            toolName: canonicalToolName(event.toolName),
            input: event.args,
          });
        } else if (event.type === 'tool_execution_end') {
          await emit({
            type: 'tool_end',
            toolCallId: event.toolCallId,
            toolName: canonicalToolName(event.toolName),
            result: event.isError ? event.result : (event.result?.details ?? event.result),
            isError: event.isError,
          });
        } else if (event.type === 'message_end' && event.message.role === 'assistant') {
          await recordTurn(event.message);
        }
      } catch (error) {
        if (error instanceof AgentEngineError && error.code === 'BUDGET_EXCEEDED') onFatal(error);
        eventProcessingError ??= error;
      }
    });
    return eventQueue;
  });

  return {
    drain: async () => {
      // A tool callback can enqueue more events while the preceding batch is settling.
      let drainedQueue: Promise<void>;
      do {
        drainedQueue = eventQueue;
        await drainedQueue;
      } while (drainedQueue !== eventQueue);
      if (eventProcessingError) throw eventProcessingError;
      return { text, usage };
    },
    close: () => {
      unsubscribe();
      return eventQueue;
    },
  };
};
