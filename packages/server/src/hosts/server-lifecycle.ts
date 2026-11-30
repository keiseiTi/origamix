import type { FastifyInstance } from 'fastify';
import type { DiagnosticLogger } from '../logging/logger';

export const createServerLifecycle = (
  server: FastifyInstance,
  input: {
    drainAgent: () => Promise<void>;
    closeStorage: () => void | Promise<void>;
    logger: DiagnosticLogger;
  },
) => {
  let closing = false;
  let closePromise: Promise<void> | undefined;
  let httpClose: Promise<void> | undefined;

  server.addHook('onRequest', async (_request, reply) => {
    if (closing)
      return reply.code(503).send({
        success: false,
        code: 503,
        data: null,
        message: '服务正在关闭，请稍后重试',
      });
  });

  const listen = async (port: number): Promise<number> => {
    await server.listen({ host: '127.0.0.1', port });
    const address = server.server.address();
    if (!address || typeof address === 'string') throw new Error('无法取得 HTTP 服务端口');
    return address.port;
  };

  const close = (): Promise<void> => {
    if (closePromise) return closePromise;
    closing = true;
    closePromise = (async () => {
      // Agent admission closes synchronously. Start HTTP/SSE shutdown while Runs drain.
      const agents = input.drainAgent();
      httpClose ??= server.close().catch((error: unknown) => {
        httpClose = undefined;
        throw error;
      });
      const http = httpClose;
      void http.catch(() => undefined);
      await agents;

      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          http,
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(
              () => reject(new Error('HTTP 关闭超时，数据库仍保留，请重试关闭')),
              5_000,
            );
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
      await input.closeStorage();
    })().catch((error: unknown) => {
      input.logger.error({ event: 'server.shutdown.failed' });
      closePromise = undefined;
      throw error;
    });
    return closePromise;
  };

  return { listen, close };
};
