import type { HttpServerInput } from '@/http/types';
import { desktopServices } from './services';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { AgentEventBroker } from '@/agent/events/event-broker';
import { ApplicationDatabase } from '@/database/database';
import { AgentRunRepository } from '@/agent/persistence/run-repository';
import { ConversationRepository } from '@/conversations/conversation-repository';
import { ProjectRepository } from '@/projects/desktop/project-repository';
import { AgentRunService } from '@/agent/page/run-service';
import { ConversationService } from '@/conversations/conversation-service';
import { ProjectService } from '@/projects/desktop/project-service';
import { createHttpServer } from '@/http/server';
import type { CreateAgentRunRequest } from '@origamix/shared';

const templatePath = fileURLToPath(new URL('../../../template', import.meta.url));
const auth = { authorization: 'Bearer desktop-token', 'x-origamix-service': 'service-instance' };

const setup = () => {
  const database = new ApplicationDatabase(':memory:');
  const projects = new ProjectRepository(database);
  const timestamp = new Date().toISOString();
  projects.reconcile(
    {
      id: 'project_a',
      path: '/tmp/a',
      name: 'A',
      status: 0,
      createdAt: timestamp,
      lastOpenedAt: timestamp,
    },
    [
      {
        id: 'page_a',
        projectId: 'project_a',
        slug: 'a',
        name: 'A',
        relativePath: 'pages/a',
        status: 0,
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    ],
  );
  projects.reconcile(
    {
      id: 'project_b',
      path: '/tmp/b',
      name: 'B',
      status: 0,
      createdAt: timestamp,
      lastOpenedAt: timestamp,
    },
    [],
  );
  const conversations = new ConversationRepository(database);
  const runs = new AgentRunRepository(database);
  const conversationService = new ConversationService(database, projects, conversations, runs);
  const runService = new AgentRunService(runs);
  const events = new AgentEventBroker();
  const dispatch = vi.fn();
  const service = {
    start: vi.fn(async (request: CreateAgentRunRequest) => {
      const started = conversationService.startRun({
        ...request,
        modelRef: 'fake/test',
        runKind: 'page_assistant',
        budget: {
          maxModelCalls: 1,
          maxToolCalls: 1,
          maxOutputTokens: 1_000,
          maxDurationMs: 1_000,
          maxSchemaBytes: 10_000,
          maxRepairAttempts: 0,
        },
        promptVersion: '1',
        policyVersion: '1',
        toolsetVersion: '1',
        materialManifestVersion: 'test',
      });
      if (started.created) {
        events.publish({
          type: 'run.queued',
          runId: started.run.id,
          projectId: started.run.projectId,
          pageId: started.run.pageId,
          requestId: started.run.clientRequestId,
          payload: { status: started.run.status },
        });
        dispatch();
      }
      return {
        run: started.run,
        conversationId: started.conversation.id,
        userMessageId: started.message.messageId,
      };
    }),
    pageActivity: async (projectId: string, pageId: string) => runs.pageActivity(projectId, pageId),
    cancel: (runId: string) => runService.cancel(runId),
  } satisfies HttpServerInput['agent']['service'];
  const server = createHttpServer({
    host: 'desktop',
    desktopToken: 'desktop-token',
    serviceInstanceId: 'service-instance',
    ...desktopServices(database, projects),
    projectService: new ProjectService(projects, templatePath),
    agent: { conversations: conversationService, runs: runService, events, service },
  });
  return { database, server, events, dispatch, runService };
};

const payload = {
  version: '1',
  projectId: 'project_a',
  pageId: 'page_a',
  clientRequestId: 'request-1',
  baseWorkingVersion: 1,
  content: { version: '1', blocks: [{ type: 'text', text: '创建表单' }] },
};

describe('Agent HTTP API', () => {
  it('replays retained progress and returns the durable terminal state without a live subscription', async () => {
    const fixture = setup();
    try {
      const created = await fixture.server.inject({
        method: 'POST',
        url: '/api/v1/agent/runs/create',
        headers: auth,
        payload,
      });
      const { runId } = created.json().data;
      await fixture.runService.transition(runId, 'failed', {
        errorCode: 'TIMEOUT',
        errorMessage: '模型请求超时',
      });
      fixture.events.publish({
        type: 'tool.activity',
        runId,
        projectId: 'project_a',
        pageId: 'page_a',
        requestId: 'request-1',
        payload: { toolName: 'get_page_context', phase: 'completed' },
      });
      const subscribe = vi.spyOn(fixture.events, 'subscribe');
      const cancelled = await fixture.server.inject({
        method: 'POST',
        url: '/api/v1/agent/runs/cancel',
        headers: auth,
        payload: { version: '1', projectId: 'project_a', runId, requestId: 'cancel-terminal' },
      });
      expect(cancelled.json().data.status).toBe('failed');
      const replay = await fixture.server.inject({
        method: 'GET',
        url: `/api/v1/projects/project_a/agent/runs/${runId}/events?replayCompleted=true`,
        headers: auth,
      });
      expect(replay.payload.match(/^event: .+$/gm)).toEqual([
        'event: run.queued',
        'event: tool.activity',
        'event: run.failed',
      ]);
      const stream = await fixture.server.inject({
        method: 'GET',
        url: `/api/v1/projects/project_a/agent/runs/${runId}/events?replayCompleted=true`,
        headers: { ...auth, 'last-event-id': '9999' },
      });
      expect(stream.payload).toContain('event: run.failed');
      expect(stream.payload).toContain('id: 10000');
      expect(stream.payload).not.toContain('event: tool.activity');
      expect(subscribe).not.toHaveBeenCalled();
      expect(fixture.dispatch).toHaveBeenCalledTimes(1);
    } finally {
      await fixture.server.close();
      fixture.database.close();
    }
  });
  it('acknowledges once with 202 and enforces project ownership', async () => {
    const fixture = setup();
    try {
      const headers = auth;
      const first = await fixture.server.inject({
        method: 'POST',
        url: '/api/v1/agent/runs/create',
        headers,
        payload,
      });
      const duplicate = await fixture.server.inject({
        method: 'POST',
        url: '/api/v1/agent/runs/create',
        headers,
        payload,
      });
      expect(first.statusCode).toBe(202);
      expect(duplicate.statusCode).toBe(202);
      expect(duplicate.json().data.runId).toBe(first.json().data.runId);
      expect(first.json().data.run.runId).toBe(first.json().data.runId);
      expect(fixture.dispatch).toHaveBeenCalledTimes(1);
      const runId = first.json().data.runId as string;
      const denied = await fixture.server.inject({
        method: 'POST',
        url: '/api/v1/agent/runs/get',
        headers: auth,
        payload: { projectId: 'project_b', runId },
      });
      expect(denied.statusCode).toBe(404);
      const cancel = await fixture.server.inject({
        method: 'POST',
        url: '/api/v1/agent/runs/cancel',
        headers,
        payload: { version: '1', projectId: 'project_a', runId, requestId: 'cancel-1' },
      });
      expect(cancel.json()).toMatchObject({ success: true, data: { runId, status: 'cancelling' } });
    } finally {
      await fixture.server.close();
      fixture.database.close();
    }
  });

  it('serves authoritative history and live SSE events after subscription', async () => {
    const fixture = setup();
    try {
      const headers = auth;
      const created = await fixture.server.inject({
        method: 'POST',
        url: '/api/v1/agent/runs/create',
        headers,
        payload,
      });
      const { runId, conversationId } = created.json().data as {
        runId: string;
        conversationId: string;
      };
      const history = await fixture.server.inject({
        method: 'POST',
        url: '/api/v1/agent/messages/list',
        headers,
        payload: { projectId: 'project_a', pageId: 'page_a', conversationId },
      });
      expect(history.json().data.messages).toHaveLength(1);
      expect(history.json().data.messages[0].runId).toBe(runId);
      const startNew = (body: Record<string, unknown>) =>
        fixture.server.inject({
          method: 'POST',
          url: '/api/v1/agent/runs/create',
          headers,
          payload: { ...payload, clientRequestId: 'new-conversation', ...body },
        });
      const second = await startNew({});
      expect(second.statusCode).toBe(202);
      expect(second.json().data.conversationId).not.toBe(conversationId);
      const replay = await startNew({});
      expect(replay.json().data.runId).toBe(second.json().data.runId);
      expect(
        (await startNew({ conversationId: second.json().data.conversationId })).statusCode,
      ).toBe(409);
      const listed = await fixture.server.inject({
        method: 'POST',
        url: '/api/v1/agent/conversations/list',
        headers,
        payload: { projectId: 'project_a', pageId: 'page_a' },
      });
      expect(
        listed
          .json()
          .data.conversations.map((item: { conversationId: string }) => item.conversationId),
      ).toEqual([second.json().data.conversationId, conversationId]);
      const oldHistory = await fixture.server.inject({
        method: 'POST',
        url: '/api/v1/agent/messages/list',
        headers,
        payload: { projectId: 'project_a', pageId: 'page_a', conversationId },
      });
      expect(
        oldHistory.json().data.messages.map((message: { runId: string }) => message.runId),
      ).toEqual([runId]);
      const streamPromise = fixture.server.inject({
        method: 'GET',
        url: `/api/v1/projects/project_a/agent/runs/${runId}/events`,
        headers: { ...headers, origin: 'http://127.0.0.1:9685' },
      });
      await vi.waitFor(() => expect(fixture.events.resourceSnapshot().subscribers).toBe(1));
      fixture.events.publish({
        type: 'tool.activity',
        runId,
        projectId: 'project_a',
        pageId: 'page_a',
        requestId: 'request-1',
        payload: { toolName: 'complete_page_run', phase: 'completed' },
      });
      fixture.events.publish({
        type: 'run.completed',
        runId,
        projectId: 'project_a',
        pageId: 'page_a',
        requestId: 'request-1',
        payload: { status: 'completed', outcome: 'changed', response: '已加入输入框。' },
      });
      const stream = await streamPromise;
      expect(stream.statusCode).toBe(200);
      expect(stream.headers['content-type']).toContain('text/event-stream');
      expect(stream.headers['access-control-allow-origin']).toBe('http://127.0.0.1:9685');
      expect(stream.headers['vary']).toBe('Origin');
      expect(stream.payload).toContain('event: run.queued');
      expect(stream.payload).toContain('event: tool.activity');
      expect(stream.payload).toContain('event: run.completed');
      expect(stream.payload).toContain('已加入输入框。');
      await vi.waitFor(() => expect(fixture.events.resourceSnapshot().subscribers).toBe(0));
      // Shutdown must also end an idle hijacked stream without a terminal event.
      const idleRun = await fixture.server.inject({
        method: 'POST',
        url: '/api/v1/agent/runs/create',
        headers: auth,
        payload: { ...payload, clientRequestId: 'idle-shutdown' },
      });
      const idle = fixture.server.inject({
        method: 'GET',
        url: `/api/v1/projects/project_a/agent/runs/${idleRun.json().data.runId}/events`,
        headers: auth,
      });
      await vi.waitFor(() => expect(fixture.events.resourceSnapshot().subscribers).toBe(1));
      await fixture.server.close();
      expect((await idle).statusCode).toBe(200);
      expect(fixture.events.resourceSnapshot().subscribers).toBe(0);
    } finally {
      await fixture.server.close();
      fixture.database.close();
    }
  });
});
