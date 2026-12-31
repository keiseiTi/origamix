import { createRequestClient, type RequestClient, type RequestTransport } from '@origamix/runtime';
import {
  defaultApplicationConfig,
  type ApiScenario,
  type ApplicationConfig,
  type PagePreviewSnapshot,
} from '@origamix/shared';

export type RequestPlan = NonNullable<PagePreviewSnapshot['requests']>;
type Preview = Pick<PagePreviewSnapshot, 'api' | 'environmentId' | 'requests'>;

const respond = (outcome: ApiScenario['outcome']) => {
  switch (outcome.kind) {
    case 'timeout':
      throw new DOMException('请求超时', 'TimeoutError');
    case 'cancelled':
      throw new DOMException('请求已取消', 'AbortError');
    case 'network':
      throw new TypeError('网络不可用');
    case 'response': {
      const headers = new Headers();
      for (const { name, value } of outcome.headers ?? []) headers.set(name, value);
      if (outcome.mediaType) headers.set('content-type', outcome.mediaType);
      return new Response(outcome.body ?? null, { status: outcome.status, headers });
    }
  }
};

export const authOperationIds = (auth: ApplicationConfig['auth']) =>
  [auth.loginApiId, auth.refreshApiId, auth.userApiId, auth.logoutApiId].filter(
    (id): id is string => !!id,
  );

export const createPreviewClient = (
  config: ApplicationConfig = defaultApplicationConfig(),
  { api, environmentId, requests }: Preview,
  workbenchOrigin: string,
): RequestClient => {
  const options = { api, environmentId, preview: { workbenchOrigin } };
  const routes = new Map<string, RequestPlan['routes'][number]['target']>();
  for (const route of requests?.routes ?? []) {
    const op = api?.operations.find((item) => item.apiId === route.apiId);
    if (!op || op.contractDigest !== route.contractDigest || routes.has(route.apiId))
      throw new Error('接口版本不匹配，请重新选择场景');
    if (
      (requests?.mode === 'mock' && route.target === 'http') ||
      (requests?.mode === 'real' && route.target !== 'http')
    )
      throw new Error('请求授权与预览模式不一致');
    routes.set(route.apiId, route.target);
  }
  if (requests?.mode === 'real') {
    if (api?.operations.some((op) => routes.get(op.apiId) !== 'http'))
      throw new Error('请确认全部真实接口');
    return createRequestClient(config, options);
  }

  const roles = authOperationIds(config.auth);
  const realAuth = roles.some((id) => routes.get(id) === 'http');
  if (realAuth && roles.some((id) => routes.get(id) !== 'http'))
    throw new Error('登录、刷新、用户信息和退出必须同时使用真实请求');
  const transport: RequestTransport = async (_url, { signal }, id) => {
    signal.throwIfAborted();
    const outcome = id && routes.get(id);
    if (!outcome || outcome === 'http') throw new Error('未选择可用场景，已阻止请求');
    return respond(outcome);
  };
  const isolated = createRequestClient(config, { ...options, transport });

  // Route before building headers. Native HTTP and synthetic responses never share a token store.
  const live = requests?.mode === 'mixed' ? createRequestClient(config, options) : undefined;
  return Object.freeze<RequestClient>({
    ...isolated,
    auth: realAuth && live ? live.auth : isolated.auth,
    apiRequest: async (id, input, signal) => {
      const target = routes.get(id);
      if (!target)
        return {
          ok: false,
          status: 0,
          data: null,
          kind: 'configuration',
          error: '未选择可用场景，已阻止请求',
        };
      const client = target === 'http' && live ? live : isolated;
      return client.apiRequest(id, input, signal);
    },
    dispose: () => {
      isolated.dispose();
      live?.dispose();
    },
  });
};

export const modes = { mock: '全部 Mock', mixed: '混合调试', real: '真实请求' };
export const modeLabel = (snapshot?: PagePreviewSnapshot) =>
  snapshot?.requests ? modes[snapshot.requests.mode] : '请求模式';
