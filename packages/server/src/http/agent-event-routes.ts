import { once } from 'node:events';
import { isAgentCommitRetryBlocked, type AgentEvent } from '@origamix/shared';
import type { ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';
import type { AgentEventBroker, AgentEventSubscription } from '../agent/events/event-broker';
import type { AgentRunRecord } from '../agent/persistence/run-repository';
import type { DiagnosticLogger } from '../logging/logger';
import { ApiError } from '../errors';

const terminalTypes = new Set(['run.completed', 'run.failed', 'run.cancelled', 'run.interrupted']);

export const registerAgentEventRoutes = (
  server: FastifyInstance,
  events: AgentEventBroker,
  requireOwnedRun: (projectId: string, runId: string) => Promise<AgentRunRecord>,
  logger?: DiagnosticLogger,
): void => {
  const streams = new Set<ServerResponse>();
  let closing = false;
  server.addHook('preClose', async () => {
    closing = true;
    for (const stream of streams) stream.end();
  });
  server.get(`/api/v1/projects/:projectId/agent/runs/:runId/events`, async (request, reply) => {
    const { projectId, runId } = request.params as { projectId: string; runId: string };
    const durable = await requireOwnedRun(projectId, runId);
    const replayCompleted =
      (request.query as { replayCompleted?: string }).replayCompleted === 'true';
    if (closing) throw new ApiError('服务正在关闭，请稍后重试', 503);
    if (streams.size >= 256) throw new ApiError('事件订阅过多，请稍后重试', 429);
    const cursor = Number(request.headers['last-event-id'] ?? -1);
    const after =
      Number.isSafeInteger(cursor) && cursor < Number.MAX_SAFE_INTEGER ? Math.max(-1, cursor) : -1;
    const terminal = ['completed', 'failed', 'cancelled', 'interrupted'].includes(durable.status);
    let subscription: AgentEventSubscription | undefined;
    const frame = (event: AgentEvent) =>
      `id: ${event.eventId}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
    const write = (event: AgentEvent): void => {
      if (reply.raw.destroyed || reply.raw.writableEnded) return;
      const accepted = reply.raw.write(frame(event));
      if (!accepted || terminalTypes.has(event.type)) {
        subscription?.close();
        reply.raw.end();
      }
    };
    if (!terminal) subscription = events.subscribe(runId, after, write);
    reply.hijack();
    // Hijacked responses bypass Fastify's normal header serialization. Copy the
    // authenticated Origin/CORS headers installed by the request boundary.
    for (const [name, value] of Object.entries(reply.getHeaders())) {
      if (value !== undefined) reply.raw.setHeader(name, value);
    }
    reply.raw.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    streams.add(reply.raw);
    const heartbeat = setInterval(() => {
      if (!reply.raw.destroyed && !reply.raw.writableEnded && !reply.raw.write(': heartbeat\n\n')) {
        subscription?.close();
        reply.raw.end();
      }
    }, 15_000);
    heartbeat.unref();
    reply.raw.on('close', () => {
      logger?.debug({
        event: 'agent.sse.closed',
        requestId: request.id,
        runId,
        outcome: reply.raw.writableFinished ? 'ended' : 'disconnected',
        durationMs: Math.round(reply.elapsedTime),
      });
      streams.delete(reply.raw);
      clearInterval(heartbeat);
      subscription?.close();
    });
    if (terminal) {
      // Replay retained progress, then send the authoritative outcome from the durable Run.
      const progress = replayCompleted
        ? events.replay(runId, after).filter((event) => !terminalTypes.has(event.type))
        : [];
      const replayAbort = new AbortController();
      const abortReplay = () => replayAbort.abort();
      reply.raw.once('close', abortReplay);
      try {
        for (const event of progress) {
          if (reply.raw.destroyed || reply.raw.writableEnded) return;
          if (!reply.raw.write(frame(event)))
            await once(reply.raw, 'drain', { signal: replayAbort.signal });
        }
      } catch {
        reply.raw.end();
        return;
      } finally {
        reply.raw.off('close', abortReplay);
      }
      const terminalEventId = (progress.at(-1)?.eventId ?? after) + 1;
      write({
        version: '1',
        eventId: terminalEventId,
        sequence: terminalEventId,
        type: `run.${durable.status}`,
        runId,
        projectId: durable.projectId,
        pageId: durable.pageId,
        requestId: durable.clientRequestId,
        occurredAt: durable.updatedAt,
        payload:
          durable.status === 'completed'
            ? {
                status: 'completed',
                outcome: durable.outcome ?? 'answered_only',
                ...(durable.resultWorkingVersion
                  ? { resultWorkingVersion: durable.resultWorkingVersion }
                  : {}),
              }
            : durable.status === 'failed'
              ? {
                  status: 'failed',
                  errorCode: durable.errorCode ?? 'INTERNAL_ERROR',
                  safeMessage: isAgentCommitRetryBlocked(durable.errorCode)
                    ? '草稿提交结果需要核对，请查看当前草稿。'
                    : 'Agent 请求未完成，请读取运行记录后重试',
                }
              : { status: durable.status },
      });
    }
    for (const event of subscription?.replay ?? []) write(event);
    if (events.isTerminal(runId) && !reply.raw.writableEnded) reply.raw.end();
  });
};
