import { registerApiCenterRoutes } from './api-center-routes';
import type { Actor } from '../actor';
import { ModelSettingsInputSchema, type ApiResult } from '@origamix/shared';
import { createServer } from 'node:http';
import { registerExtensionRoutes, type RequestIdentity } from './extensions';
import { registerProjectExportRoutes } from './project-export-routes';
import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
  type FastifyServerOptions,
} from 'fastify';
import { nanoid } from 'nanoid';
import { ApiError } from '../errors';
import { registerAgentUsageRoutes } from './agent-usage-routes';
import { registerAgentRoutes } from './agent-routes';
import { registerApplyRoutes } from './apply-routes';
import { registerPageRoutes } from './page-routes';
import { registerProjectAgentRoutes } from './project-agent-routes';
import { registerProjectRoutes } from './project-routes';
import { registerRuntimeRoutes } from './runtime-routes';
import { registerSchemaRoutes } from './schema-routes';
import type { HttpServerInput, RouteAdapter, RouteInput } from './types';

const errorStatus = (error: unknown): number => {
  if (error instanceof ApiError) return error.statusCode;
  const statusCode =
    typeof error === 'object' && error !== null && 'statusCode' in error
      ? error.statusCode
      : undefined;
  return typeof statusCode === 'number' && statusCode >= 400 ? statusCode : 500;
};

const failure = (error: unknown, fallbackStatus = 500): ApiResult<never> => {
  const statusCode = error instanceof ApiError ? error.statusCode : fallbackStatus;
  return {
    success: false,
    code: error instanceof ApiError ? error.code : statusCode,
    data: null,
    ...(error instanceof ApiError && error.details !== undefined ? { details: error.details } : {}),
    message:
      error instanceof ApiError
        ? error.message
        : statusCode < 500 && error instanceof Error
          ? error.message
          : '服务器内部错误',
  };
};

declare module 'fastify' {
  interface FastifyContextConfig {
    usesModel?: boolean;
  }
}
const identities = new WeakMap<FastifyRequest, { identity?: RequestIdentity; actor?: Actor }>();

const installRequestBoundary = (server: FastifyInstance, input: HttpServerInput): void => {
  const errors = new WeakMap<FastifyRequest, number>();
  const allowedOrigins = new Set(
    input.allowedOrigins ?? ['null', 'http://localhost:9685', 'http://127.0.0.1:9685'],
  );
  server.addHook('onRequest', async (request, reply) => {
    reply.header('X-Request-Id', request.id);
    const production = input.host === 'web' ? input.productionWeb : undefined;
    if (production) {
      production.setHeaders(reply.raw);
      if (!production.trustedOrigin(request.raw, true))
        return reply.code(403).send(failure(new ApiError('请求来源不受信任', 403), 403));
      const session = production.session(request.raw);
      if (!session)
        return reply.header('X-Origamix-Session-Required', '1').code(401).send({
          success: false,
          code: 401,
          data: null,
          message: '会话已结束，请重新登录',
        });
      const revoke = () => reply.raw.destroy();
      session.addEventListener('abort', revoke, { once: true });
      reply.raw.once('close', () => session.removeEventListener('abort', revoke));
      return;
    }
    const origin = request.headers.origin;
    if (origin && !allowedOrigins.has(origin))
      return reply.code(403).send({
        success: false,
        code: 403,
        data: null,
        message: '请求来源不受信任',
      });
    if (origin) {
      reply.header('Access-Control-Allow-Origin', origin);
      reply.header('Vary', 'Origin');
      reply.header('Access-Control-Expose-Headers', 'X-Request-Id');
      reply.header(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, Last-Event-ID, X-Origamix-Service, X-Request-Id',
      );
      reply.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    if (request.method === 'OPTIONS') return reply.code(204).send();
    if (
      request.headers.authorization !== `Bearer ${input.desktopToken}` ||
      request.headers['x-origamix-service'] !== input.serviceInstanceId
    )
      return reply.code(401).send({
        success: false,
        code: 401,
        data: null,
        message: '桌面会话无效',
      });
  });
  // Host authentication runs first. Authorize the validated route, including ZIP and SSE.
  if (input.host === 'web') {
    server.addHook('preHandler', (request, _reply, done) => {
      const authorize = async () => {
        const requestId = request.id;
        const identity = await input.identity?.({ requestId, cookie: request.headers.cookie });
        if (input.identity && (typeof identity?.subject !== 'string' || !identity.subject.trim()))
          throw new ApiError('身份验证失败', 401);
        const proceed = async (actor?: Actor) => {
          identities.set(request, { identity, actor });
          if (
            input.accessPolicy &&
            (await input.accessPolicy({
              requestId,
              identity,
              actor,
              method: request.method,
              route: request.routeOptions.url ?? '<unmatched>',
              params: request.params,
              query: request.query,
              body: request.body,
            })) !== true
          )
            throw new ApiError('无权执行该操作', 403);
          if (request.routeOptions.config.usesModel && input.prepareModel)
            await input.prepareModel(done);
          else done();
        };
        return input.withActor ? input.withActor(identity, proceed) : proceed();
      };
      void authorize().catch(done);
    });
  }
  server.addHook('onResponse', async (request, reply) => {
    const route = request.routeOptions.url ?? '<unmatched>';
    const statusCode = reply.statusCode;
    const level =
      statusCode >= 500
        ? 'error'
        : statusCode >= 400
          ? 'warn'
          : route === '/api/v1/health'
            ? 'debug'
            : 'info';
    input.logger?.[level]({
      event: 'http.request.completed',
      requestId: request.id,
      route,
      statusCode,
      errorCode: statusCode >= 400 ? (errors.get(request) ?? statusCode) : undefined,
      durationMs: Math.round(reply.elapsedTime),
    });
  });
  server.setErrorHandler((error, request, reply) => {
    const statusCode = errorStatus(error);
    if (error instanceof ApiError) errors.set(request, error.code);
    return reply.code(statusCode).send(failure(error, statusCode));
  });
};

const route: RouteAdapter =
  <T>(handler: (request: RouteInput<T>) => Promise<unknown> | unknown, successStatus = 200) =>
  async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    reply.code(successStatus).send({
      success: true,
      code: 200,
      data: await handler({
        body: request.body as T,
        ...identities.get(request),
        requestId: request.id,
      }),
    });
  };

export const createHttpServer = (input: HttpServerInput): FastifyInstance => {
  const production = input.host === 'web' ? input.productionWeb : undefined;
  const options: FastifyServerOptions = {
    ...(production && {
      serverFactory: (handler: Parameters<NonNullable<FastifyServerOptions['serverFactory']>>[0]) =>
        createServer((request, response) => {
          const path = request.url?.split('?')[0];
          if (path === '/api/v1' || path?.startsWith('/api/v1/')) handler(request, response);
          else production.serve(request, response);
        }),
    }),
    bodyLimit: 2 * 1024 * 1024,
    ...(input.logger ? { loggerInstance: input.logger } : { logger: false }),
    logController: new Fastify.LogController({ disableRequestLogging: true }),
    requestIdHeader: false,
    genReqId: () => nanoid(),
    ajv: { customOptions: { removeAdditional: false } },
  };
  const server = Fastify(options);
  installRequestBoundary(server, input);
  if (production) server.addHook('preClose', async () => production.close());
  server.get('/api/v1/health', async () => ({
    success: true,
    code: 200,
    data: {
      serviceInstanceId: input.serviceInstanceId,
    },
  }));
  const modelSettings = input.modelSettings;
  if (modelSettings) {
    server.post(
      '/api/v1/settings/model/test',
      { config: { usesModel: true }, schema: { body: ModelSettingsInputSchema } },
      route(({ body }) => modelSettings.test(body)),
    );
    server.post(
      '/api/v1/settings/model/get',
      { config: { usesModel: true } },
      route(() => modelSettings.get()),
    );
    server.post(
      '/api/v1/settings/model/save',
      { config: { usesModel: true }, schema: { body: ModelSettingsInputSchema } },
      route(({ body }) => modelSettings.save(body)),
    );
  }
  const template = input.templateDownload;
  if (template)
    server.get<{ Params: { version: string } }>(
      '/api/v1/templates/:version/download',
      async (request, reply) => {
        if (request.params.version !== template.version)
          return reply.code(404).send({
            success: false,
            code: 404,
            data: null,
            message: '模板版本不存在',
          });
        return reply
          .type('application/zip')
          .header(
            'Content-Disposition',
            `attachment; filename="origamix-template-${template.version}.zip"`,
          )
          .header('Cache-Control', 'private, no-store')
          .header('X-Template-SHA256', template.sha256)
          .send(template.body);
      },
    );
  const context = { server, input, route };
  server.addHook('preClose', input.projectAgent.shutdown);
  registerProjectAgentRoutes(context);
  registerProjectRoutes(context);
  registerApiCenterRoutes(context);
  registerPageRoutes(context);
  registerProjectExportRoutes(context);
  registerSchemaRoutes(context);
  registerApplyRoutes(context);
  registerRuntimeRoutes(context);
  registerAgentRoutes(context);
  registerAgentUsageRoutes(context);
  registerExtensionRoutes(context);
  return server;
};
