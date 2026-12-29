import { isAgentCommitRetryBlocked } from '@origamix/shared';
import type {
  AgentEvent,
  AgentMessage,
  AgentRun,
  AgentRunStatus,
  ClarificationResult,
} from '@origamix/shared';

export interface AgentChatState {
  messages: AgentMessage[];
  run: AgentRun | null;
  streamedText: string;
  stage: AgentRunStatus | null;
  progressMessage: string | null;
  progressHistory: string[];
  committedWorkingVersion: number | null;
  lastEventId: number;
  error: string | null;
  connection: 'idle' | 'connecting' | 'connected' | 'recovering';
}

export type AgentChatAction =
  | {
      type: 'history.loaded';
      messages: AgentMessage[];
      run?: AgentRun | null;
      preserveStream?: boolean;
    }
  | { type: 'messages.prepended'; conversationId: string; messages: AgentMessage[] }
  | { type: 'history.failed'; message: string }
  | { type: 'submission.started' }
  | { type: 'run.queued'; run: AgentRun }
  | { type: 'event.received'; event: AgentEvent }
  | { type: 'connection.changed'; connection: AgentChatState['connection'] }
  | { type: 'reset' };

export const initialAgentChatState: AgentChatState = {
  messages: [],
  run: null,
  streamedText: '',
  stage: null,
  progressMessage: null,
  progressHistory: [],
  committedWorkingVersion: null,
  lastEventId: -1,
  error: null,
  connection: 'idle',
};

const terminalStatuses = new Set<AgentRunStatus>([
  'completed',
  'failed',
  'cancelled',
  'interrupted',
]);

export const isRunActive = (status?: AgentRunStatus | null): boolean => {
  return Boolean(status && !terminalStatuses.has(status));
};

const payloadRecord = (payload: unknown): Record<string, unknown> => {
  return payload && typeof payload === 'object' && !Array.isArray(payload)
    ? (payload as Record<string, unknown>)
    : {};
};

const payloadString = (payload: unknown, keys: string[]): string | undefined => {
  const record = payloadRecord(payload);
  for (const key of keys) if (typeof record[key] === 'string') return record[key];
  return undefined;
};

const statusFromEvent = (event: AgentEvent): AgentRunStatus | undefined => {
  if (event.type === 'run.progress') {
    const value = payloadRecord(event.payload).status;
    const progressStatuses: AgentRunStatus[] = [
      'preparing',
      'reasoning',
      'reading',
      'deciding',
      'validating',
      'repairing',
      'committing',
    ];
    if (typeof value === 'string' && progressStatuses.includes(value as AgentRunStatus)) {
      return value as AgentRunStatus;
    }
  }
  if (event.type === 'run.queued') return 'queued';
  if (event.type === 'run.completed') return 'completed';
  if (event.type === 'run.failed') return 'failed';
  if (event.type === 'run.cancelled') return 'cancelled';
  if (event.type === 'run.interrupted') return 'interrupted';
  return undefined;
};

const toolLabels: Record<string, string> = {
  get_page_context: '读取页面上下文',
  get_schema_outline: '读取页面结构',
  get_schema_fragment: '读取元素详情',
  search_materials: '查找可用物料',
  get_material_manifest: '读取物料定义',
  get_page_logic_context: '读取事件与变量',
  get_event_flow: '读取事件流程',
  get_flow_node_manifest: '读取逻辑节点定义',
  search_product_docs: '查询产品规则',
  validate_page_operations: '预检页面操作',
  get_capability_manifests: '读取物料和节点定义',
  allocate_element_ids: '分配元素 ID',
  prepare_block: '准备组合模块',
  get_page_diagnostics: '检查页面诊断',
  complete_page_run: '提交处理结果',
};

const toolProgress = (payload: Record<string, unknown>): string | null => {
  if (typeof payload.toolName !== 'string') return null;
  const label = toolLabels[payload.toolName] ?? payload.toolName;
  const phase =
    payload.phase === 'started'
      ? '开始'
      : payload.phase === 'completed'
        ? '完成'
        : payload.phase === 'failed' || payload.phase === 'denied'
          ? '失败'
          : null;
  return phase ? `${label} · ${phase}` : null;
};

export const agentProgressEntry = (event: AgentEvent): string | null => {
  const payload = payloadRecord(event.payload);
  switch (event.type) {
    case 'run.progress':
      return typeof payload.message === 'string' ? payload.message : null;
    case 'tool.activity':
      return toolProgress(payload);
    case 'working.committed':
      return '页面操作链已执行，草稿已更新';
    case 'run.completed':
      return '处理完成';
    case 'run.failed':
      return '处理失败';
    default:
      return null;
  }
};

/** Applies replayable SSE events. Duplicate and out-of-order events are intentionally ignored. */

const hasAssistantReply = (messages: AgentMessage[], runId: string | undefined) =>
  messages.some(
    (message) =>
      message.runId === runId &&
      message.role === 'assistant' &&
      messageText(message).trim().length > 0,
  );

const mergeHistory = (
  state: AgentChatState,
  action: Extract<AgentChatAction, { type: 'history.loaded' }>,
): AgentChatState => {
  const messages = [...action.messages].sort((a, b) => a.sequence - b.sequence);
  // A history response can arrive while the same run is still streaming.
  if (action.preserveStream && action.run?.runId === state.run?.runId)
    return { ...state, messages };
  const changedRun = action.run?.runId !== state.run?.runId;
  const hasDurableAnswer = hasAssistantReply(messages, action.run?.runId);
  const terminalProgress =
    action.run?.status === 'completed'
      ? '处理完成'
      : action.run?.status === 'failed'
        ? '处理失败'
        : null;
  const progressHistory =
    terminalProgress && state.progressHistory.at(-1) !== terminalProgress
      ? [...state.progressHistory, terminalProgress]
      : state.progressHistory;
  return {
    ...state,
    messages,
    run: action.run ?? null,
    stage: action.run?.status ?? null,
    streamedText: changedRun || hasDurableAnswer ? '' : state.streamedText,
    progressMessage: isRunActive(action.run?.status) ? state.progressMessage : null,
    progressHistory: changedRun ? (terminalProgress ? [terminalProgress] : []) : progressHistory,
    lastEventId: changedRun ? -1 : state.lastEventId,
    committedWorkingVersion: action.run?.resultWorkingVersion
      ? action.run.resultWorkingVersion
      : changedRun
        ? null
        : state.committedWorkingVersion,
    error:
      action.run?.status === 'interrupted' ? '上次生成因服务重启而中断，请重新描述并发送。' : null,
    connection: !changedRun && isRunActive(action.run?.status) ? state.connection : 'idle',
  };
};

const updateRun = (
  run: AgentRun,
  event: AgentEvent,
  status: AgentRunStatus | undefined,
  eventPayload: Record<string, unknown>,
): AgentRun => ({
  ...run,
  ...(status ? { status } : {}),
  ...(event.type === 'run.failed' && typeof eventPayload.errorCode === 'string'
    ? { errorCode: eventPayload.errorCode }
    : {}),
  ...(event.type === 'run.completed' && typeof eventPayload.outcome === 'string'
    ? { outcome: eventPayload.outcome as AgentRun['outcome'] }
    : {}),
  ...(event.type === 'run.completed' && typeof eventPayload.resultWorkingVersion === 'number'
    ? { resultWorkingVersion: eventPayload.resultWorkingVersion }
    : {}),
  ...(event.type === 'clarification.available' && eventPayload.clarification
    ? { clarification: eventPayload.clarification as ClarificationResult }
    : {}),
});
const receiveEvent = (state: AgentChatState, event: AgentEvent): AgentChatState => {
  if (!state.run || event.runId !== state.run.runId || event.pageId !== state.run.pageId) {
    return state;
  }
  if (event.eventId <= state.lastEventId) return state;
  const status = statusFromEvent(event);
  const eventPayload = payloadRecord(event.payload);
  const text =
    event.type === 'run.completed' && typeof eventPayload.response === 'string'
      ? eventPayload.response
      : '';
  const progressMessage =
    event.type === 'run.progress' && typeof eventPayload.message === 'string'
      ? eventPayload.message
      : status && terminalStatuses.has(status)
        ? null
        : state.progressMessage;
  const error =
    event.type === 'run.failed'
      ? (payloadString(event.payload, ['safeMessage']) ?? '生成失败，请重试。')
      : event.type === 'run.cancelled'
        ? null
        : state.error;
  const progressEntry = agentProgressEntry(event);
  const progressHistory =
    progressEntry && state.progressHistory.at(-1) !== progressEntry
      ? [...state.progressHistory, progressEntry]
      : state.progressHistory;
  const run = updateRun(state.run, event, status, eventPayload);
  return {
    ...state,
    run,
    lastEventId: event.eventId,
    streamedText:
      text && !hasAssistantReply(state.messages, event.runId) ? text : state.streamedText,
    stage: status ?? state.stage,
    progressMessage,
    progressHistory,
    committedWorkingVersion:
      (event.type === 'working.committed' || event.type === 'run.completed') &&
      typeof eventPayload.resultWorkingVersion === 'number'
        ? eventPayload.resultWorkingVersion
        : state.committedWorkingVersion,
    error,
    connection: status && terminalStatuses.has(status) ? 'idle' : 'connected',
  };
};

export const agentChatReducer = (
  state: AgentChatState,
  action: AgentChatAction,
): AgentChatState => {
  if (action.type === 'reset') return initialAgentChatState;
  if (action.type === 'connection.changed') return { ...state, connection: action.connection };
  if (action.type === 'messages.prepended') {
    if (state.messages[0]?.conversationId !== action.conversationId) return state;
    const existing = new Set(state.messages.map(({ messageId }) => messageId));
    return {
      ...state,
      messages: [
        ...action.messages.filter(({ messageId }) => !existing.has(messageId)),
        ...state.messages,
      ],
    };
  }
  if (action.type === 'history.failed')
    return { ...state, error: action.message, connection: 'idle' };
  if (action.type === 'submission.started')
    return {
      ...state,
      run: null,
      stage: 'queued',
      streamedText: '',
      progressMessage: '正在提交请求',
      progressHistory: ['正在提交请求'],
      committedWorkingVersion: null,
      error: null,
      connection: 'connecting',
    };
  if (action.type === 'history.loaded') return mergeHistory(state, action);
  if (action.type === 'run.queued') {
    return {
      ...state,
      run: action.run,
      // The Run snapshot can already be terminal for a fast model. Replay SSE
      // before presenting that terminal result so the execution path remains visible.
      stage: 'queued',
      streamedText: '',
      progressMessage: null,
      progressHistory: ['请求已进入处理队列'],
      committedWorkingVersion: null,
      lastEventId: -1,
      error: null,
      connection: 'connecting',
    };
  }

  return receiveEvent(state, action.event);
};
export const messageText = (message: AgentMessage): string => {
  return message.content.blocks
    .filter((block): block is Extract<typeof block, { type: 'text' }> => block.type === 'text')
    .map((block) => block.text)
    .join('\n');
};

export const resolveChatRetry = (state: AgentChatState) => {
  const task = state.run?.projectTask;
  const failedRun = state.run;
  const retryMessage =
    failedRun &&
    !failedRun.resultWorkingVersion &&
    !isAgentCommitRetryBlocked(failedRun.errorCode) &&
    ['failed', 'cancelled', 'interrupted'].includes(failedRun.status)
      ? state.messages.find(
          (message) => message.role === 'user' && message.runId === failedRun.runId,
        )
      : undefined;
  const retryText = retryMessage?.content.blocks.every((block) => block.type === 'text')
    ? messageText(retryMessage).trim()
    : '';
  // Clarification and preview repair need fresh evidence from their original UI.
  const retryRunId =
    retryText && !retryText.startsWith('选择澄清项：') ? failedRun?.runId : undefined;

  const delegated = Boolean(task || /^project_[a-f0-9]{32}_\d+$/.test(failedRun?.requestId ?? ''));
  return { retryText, retryRunId, delegated };
};
