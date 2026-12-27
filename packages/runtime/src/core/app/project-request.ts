import type { ApplicationConfig, ProjectApiDocument } from '@origamix/shared';
import { resolveRequestURL, type createTransport } from './request';

export interface ApiInput {
  path?: Record<string, unknown>;
  query?: Record<string, unknown>;
  header?: Record<string, unknown>;
  body?: unknown;
}

const field = (data: unknown, path?: string) => {
  if (!path) return data;
  for (const key of path.split('.')) {
    if (!data || typeof data !== 'object' || !Object.hasOwn(data, key)) return undefined;
    data = (data as Record<string, unknown>)[key];
  }
  return data;
};

export const readResponse = async (response: Response): Promise<unknown> => {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return text;
  }
};

const validateInput = (schema: unknown, value: unknown, label: string, required = false): void => {
  if (value === undefined) {
    if (required) throw new Error('缺少必填参数 ' + label);
    return;
  }
  const type = field(schema, 'type');
  const types = Array.isArray(type) ? type : [type];
  const actual = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  if (
    type &&
    !types.includes(actual) &&
    !(Number.isInteger(value) && types.includes('integer')) &&
    !(value === null && field(schema, 'nullable'))
  )
    throw new Error('参数类型不符 ' + label);
  if (Array.isArray(value)) {
    const items = field(schema, 'items');
    if (items)
      value.forEach((item, index) => validateInput(items, item, label + '[' + index + ']'));
  }
  if (actual === 'object') {
    const keys = field(schema, 'required');
    const properties = field(schema, 'properties');
    if (properties && typeof properties === 'object')
      for (const [key, child] of Object.entries(properties))
        validateInput(
          child,
          Object.hasOwn(value as object, key) ? (value as Record<string, unknown>)[key] : undefined,
          label + '.' + key,
          Array.isArray(keys) && keys.includes(key),
        );
  }
};

const buildRequest = (
  baseUrl: string,
  origin: string | undefined,
  path: string,
  input: ApiInput,
  authHeader: string,
) => {
  const base = new URL(baseUrl, origin);
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  const route = path.replace(/[{]([^{}]+)[}]/g, (_, key: string) => {
    const value = input.path && Object.hasOwn(input.path, key) ? input.path[key] : undefined;
    if (
      !['string', 'boolean', 'number'].includes(typeof value) ||
      !String(value).trim() ||
      /^\.{1,2}$/.test(String(value))
    )
      throw new Error('路径参数无效 ' + key);
    return encodeURIComponent(String(value));
  });
  const url = resolveRequestURL(route, base);
  for (const [key, value] of Object.entries(input.query ?? {})) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value])
      url.searchParams.append(key, typeof item === 'string' ? item : JSON.stringify(item));
  }
  const headers = new Headers();
  for (const [key, value] of Object.entries(input.header ?? {})) {
    if (value === undefined) continue;
    if (
      !['number', 'boolean', 'string'].includes(typeof value) ||
      /^(?:cookie2?|authorization|proxy-.*|host|origin|referer|sec-.*)$/i.test(key) ||
      key.toLowerCase() === authHeader.toLowerCase()
    )
      throw new Error('请求头无效或属于认证配置');
    headers.set(key, String(value));
  }
  if (input.body !== undefined && !headers.has('content-type'))
    headers.set('content-type', 'application/json');
  return { url, headers };
};

export const createApiRequest = (
  transport: ReturnType<typeof createTransport>,
  auth: ApplicationConfig['auth'],
  document?: ProjectApiDocument,
  environmentId?: string,
  origin?: string,
) => {
  const operations = new Map(document?.operations.map((op) => [op.apiId, op]));
  return async (apiId: string, input: ApiInput = {}, signal?: AbortSignal) => {
    const op = operations.get(apiId);
    if (!op) throw new Error('项目接口不存在，请重新选择');
    const service = document?.services.find((s) => s.serviceId === op.serviceId);
    const endpoint = service?.endpoints.find((e) => e.environmentId === environmentId);
    if (!endpoint || !service) throw new Error('请先选择环境并配置服务地址');
    if (!origin && endpoint.baseUrl.startsWith('/'))
      throw new Error('预览与调试需要独立的 HTTP(S) 服务地址');
    if (op.method === 'GET' && input.body !== undefined) throw new Error('GET 不支持请求体');
    validateInput(op.requestSchema, { path: {}, query: {}, header: {}, ...input }, '请求');
    const { url, headers } = buildRequest(endpoint.baseUrl, origin, op.path, input, auth.header);
    const login = auth.enabled && apiId === auth.loginApiId;
    const inherit = service.auth === 'inherit';
    const epoch = transport.epoch();
    const deadline = AbortSignal.timeout(transport.timeout);
    const combined = signal ? AbortSignal.any([deadline, signal]) : deadline;
    const response = await transport.send(
      url,
      { method: op.method, headers, body: JSON.stringify(input.body), signal: combined },
      { inherit, login, path: op.path },
    );
    const raw = await readResponse(response);
    combined.throwIfAborted();
    const policy = service.responsePolicy;
    const noContent = response.status === 204 || response.status === 205;
    const ok =
      response.ok &&
      (noContent ||
        !policy?.successPath ||
        !!policy.successValues?.some((v) => v === field(raw, policy.successPath)));
    const data = field(raw, policy?.dataPath);
    if (ok && !noContent && policy?.dataPath && data === undefined)
      throw new Error('响应缺少配置的数据字段');
    if (ok && auth.enabled && epoch === transport.epoch()) {
      if (login || apiId === auth.refreshApiId) {
        if (auth.mode === 'cookie') transport.auth.setAuthenticated(true);
        else {
          const token = field(raw, auth.tokenPath ?? 'data.token');
          if (typeof token !== 'string') throw new Error('未找到登录凭证，请检查 Token 路径');
          transport.auth.setToken(token);
        }
      } else if (apiId === auth.logoutApiId) transport.auth.clear();
      else if (apiId === auth.userApiId && auth.mode === 'cookie' && inherit)
        transport.auth.setAuthenticated(true);
    }
    const message = policy?.messagePath && field(raw, policy.messagePath);
    return {
      ok,
      status: response.status,
      data: data ?? null,
      error: ok
        ? null
        : typeof message === 'string' && message
          ? message
          : response.ok
            ? '业务请求失败'
            : 'HTTP ' + response.status,
    };
  };
};
