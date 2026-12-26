import {
  validateAgentEvent,
  validateCreateAgentRunResponse,
  validateGetPageAgentActivityResponse,
} from '@origamix/shared';

import type {
  AgentEvent,
  CancelAgentRunResponse,
  CreateAgentRunRequest,
  CreateAgentRunResponse,
  GetAgentRunResponse,
  GetPageAgentActivityResponse,
  ListConversationsResponse,
  ListMessagesResponse,
} from '@origamix/shared';
import { type HttpClient } from './request';

export interface AgentEventSubscriptionOptions {
  afterEventId?: number;
  replayCompleted?: boolean;
  onOpen?(): void;
  onEvent(event: AgentEvent): void;
  onError?(error: Error): void;
  onClose?(): void;
}

export const createAgentService = (client: HttpClient) => {
  const { openEventStream, readRequest, request, subscribeBackendStatus } = client;
  const getPageAgentActivity = (projectId: string, pageId: string) =>
    readRequest<GetPageAgentActivityResponse>(
      '/agent/pages/activity',
      { projectId, pageId },
      (value): value is GetPageAgentActivityResponse =>
        validateGetPageAgentActivityResponse(value).valid,
    );

  const listConversations = (projectId: string, pageId: string, offset?: number) =>
    readRequest<ListConversationsResponse>('/agent/conversations/list', {
      projectId,
      pageId,
      offset,
    });

  const listMessages = (
    projectId: string,
    pageId: string,
    conversationId: string,
    cursor?: { afterSequence: number } | { beforeSequence: number },
  ) =>
    readRequest<ListMessagesResponse>('/agent/messages/list', {
      projectId,
      pageId,
      conversationId,
      ...cursor,
    });

  const createAgentRun = (input: CreateAgentRunRequest) =>
    request<CreateAgentRunResponse>(
      '/agent/runs/create',
      input,
      (value): value is CreateAgentRunResponse => validateCreateAgentRunResponse(value).valid,
    );

  const getAgentRun = (projectId: string, runId: string) =>
    readRequest<GetAgentRunResponse>('/agent/runs/get', { projectId, runId });

  const cancelAgentRun = (projectId: string, runId: string, requestId: string) =>
    request<CancelAgentRunResponse>('/agent/runs/cancel', {
      version: '1',
      projectId,
      runId,
      requestId,
    });

  /** Authenticated fetch-based SSE; EventSource cannot carry the desktop bearer token. */
  const subscribeAgentEvents = (
    projectId: string,
    runId: string,
    options: AgentEventSubscriptionOptions,
  ): (() => void) => {
    let controller = new AbortController();
    let generation = 0;
    let lastEventId = options.afterEventId ?? -1;
    let stopped = false;

    const connect = async (refresh = false, epoch = generation): Promise<void> => {
      const ownedController = controller;
      const query = options.replayCompleted ? '?replayCompleted=true' : '';
      const { response, streamSignal, refreshRequired } = await openEventStream(
        `/projects/${encodeURIComponent(projectId)}/agent/runs/${encodeURIComponent(runId)}/events${query}`,
        lastEventId,
        ownedController.signal,
        refresh,
      );
      const active = () => !stopped && epoch === generation && !streamSignal.aborted;
      if (!active()) return;
      if (refreshRequired) return connect(true, epoch);
      if (!response.ok || !response.body) throw new Error(`事件流连接失败（${response.status}）`);
      options.onOpen?.();
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (active()) {
        const { done, value } = await reader.read();
        if (done || !active()) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() ?? '';
        for (const frame of frames) {
          const data = frame
            .split(/\r?\n/)
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trimStart())
            .join('\n');
          if (!data) continue;
          let value: unknown;
          try {
            value = JSON.parse(data);
          } catch {
            continue;
          }
          if (!active() || !validateAgentEvent(value).valid) continue;
          const event = value as AgentEvent;
          if (
            event.projectId !== projectId ||
            event.runId !== runId ||
            event.eventId <= lastEventId
          )
            continue;
          lastEventId = event.eventId;
          options.onEvent(event);
        }
      }
      if (active()) options.onClose?.();
    };
    const start = () => {
      controller.abort();
      controller = new AbortController();
      const epoch = ++generation;
      void connect(false, epoch).catch((error: unknown) => {
        if (!stopped && epoch === generation && !controller.signal.aborted)
          options.onError?.(error instanceof Error ? error : new Error('事件流连接失败'));
      });
    };
    const unsubscribe = subscribeBackendStatus((status) => {
      if (status === 'ready') {
        // Replay buffers are process-local; the new service owns a new event sequence.
        lastEventId = -1;
        start();
      } else {
        generation += 1;
        controller.abort();
      }
    });
    start();
    return () => {
      stopped = true;
      generation += 1;
      unsubscribe();
      controller.abort();
    };
  };

  return {
    getPageAgentActivity,
    listConversations,
    listMessages,
    createAgentRun,
    getAgentRun,
    cancelAgentRun,
    subscribeAgentEvents,
  };
};
