import type { ApplicationConfig, ApiExecutionManifest, ApiCallResult } from '@origamix/shared';
import { encodeRequest, type ApiInput } from './encode';
import { untilAborted, type createTransport } from './request';

type Operation = ApiExecutionManifest['operations'][number];
type Service = ApiExecutionManifest['services'][number];

const field = (data: unknown, path = '') => {
  if (!path) return data;
  for (const part of path.slice(1).split('/')) {
    const key = part.replaceAll('~1', '/').replaceAll('~0', '~');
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

const decode = async (response: Response, op: Operation, policy: Service['responsePolicy']) => {
  const { status } = response;
  const empty = op.method === 'HEAD' || status === 204 || status === 205;
  if (empty && response.ok) return { raw: null, data: null };
  const media = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  const codes = [String(status), Math.floor(status / 100) + 'XX', 'default'];
  const code = codes.find((c) => op.responses.some((r) => r.status === c));
  const branch = op.responses.find(
    (r) => r.status === code && (!r.mediaType || r.mediaType.toLowerCase() === media),
  );
  if (!branch) throw new Error('没有匹配的响应格式');
  if (branch.decoder === 'empty') return { raw: null, data: null };
  const raw: unknown = branch.decoder === 'json' ? await response.json() : await response.text();
  if (policy.success && !policy.success.values.some((v) => v === field(raw, policy.success?.path)))
    return { raw, data: null, failed: true };
  const data = field(raw, policy.dataPath);
  if (data === undefined) throw new Error('响应缺少数据字段');
  return { raw, data };
};

export const createApiRequest = (
  transport: ReturnType<typeof createTransport>,
  auth: ApplicationConfig['auth'],
  manifest?: ApiExecutionManifest,
  environmentId = 'default',
  origin?: string,
) => {
  const operations = new Map(manifest?.operations.map((op) => [op.apiId, op]));
  return async (
    apiId: string,
    input: ApiInput = {},
    signal?: AbortSignal,
  ): Promise<ApiCallResult> => {
    const deadline = AbortSignal.timeout(transport.timeout);
    const combined = AbortSignal.any([deadline, transport.signal, ...(signal ? [signal] : [])]);
    let stage: 'configuration' | 'network' | 'decode' = 'configuration';
    let status = 0;
    try {
      combined.throwIfAborted();
      const op = operations.get(apiId);
      if (!op) throw new Error('项目接口不存在，请重新选择');
      const service = manifest?.services.find((s) => s.serviceId === op.serviceId);
      const endpoint =
        service?.endpoints.find((e) => e.environmentId === environmentId) ??
        (environmentId === 'preview'
          ? service?.endpoints.find((e) => e.environmentId === 'default')
          : undefined);
      if (!service || !endpoint) throw new Error('服务地址未配置');
      if (!origin && endpoint.baseUrl.startsWith('/'))
        throw new Error('预览与调试需要独立的 HTTP(S) 服务地址');
      const { url, headers, body } = encodeRequest(
        op,
        input,
        new URL(endpoint.baseUrl, origin),
        auth.header,
      );
      const login = auth.enabled && apiId === auth.loginApiId;
      const inherit = service.auth === 'inherit';
      const epoch = transport.epoch();
      stage = 'network';
      const response = await transport.send(
        url,
        { method: op.method, headers, body, signal: combined },
        { inherit, login, path: op.path, apiId },
      );
      stage = 'decode';
      status = response.status;
      if (!response.ok)
        return { ok: false, status, kind: 'http', data: null, error: 'HTTP ' + status };
      const { responsePolicy } = service;
      const result = await untilAborted(decode(response, op, responsePolicy), combined);
      combined.throwIfAborted();
      if (result.failed) {
        const message = responsePolicy.messagePath && field(result.raw, responsePolicy.messagePath);
        return {
          ok: false,
          status,
          kind: 'business',
          data: null,
          error: (typeof message === 'string' && message) || '业务请求失败',
        };
      }
      if (auth.enabled && inherit && epoch === transport.epoch()) {
        if (login || apiId === auth.refreshApiId) {
          if (auth.mode === 'cookie') transport.auth.setAuthenticated(true);
          else {
            const token = field(
              result.raw,
              '/' + (auth.tokenPath ?? 'data.token').split('.').join('/'),
            );
            if (typeof token !== 'string') throw new Error('登录凭证无效');
            transport.auth.setToken(token);
          }
        } else if (apiId === auth.logoutApiId) transport.auth.clear();
        else if (apiId === auth.userApiId && auth.mode === 'cookie')
          transport.auth.setAuthenticated(true);
      }
      return { ok: true, status, data: result.data, error: null };
    } catch (error) {
      const fault = error instanceof DOMException ? error.name : undefined;
      if (combined.aborted || fault === 'AbortError' || fault === 'TimeoutError') {
        const timeout = combined.aborted
          ? deadline.aborted && combined.reason === deadline.reason
          : fault === 'TimeoutError';
        return {
          ok: false,
          status: 0,
          data: null,
          kind: timeout ? 'timeout' : 'cancelled',
          error: timeout ? '请求超时' : '请求已取消',
        };
      }
      if (stage === 'decode')
        return { ok: false, status, data: null, kind: 'decode', error: '响应与接口配置不匹配' };
      return {
        ok: false,
        status: 0,
        data: null,
        kind: stage,
        error: stage === 'configuration' && error instanceof Error ? error.message : '网络请求失败',
      };
    }
  };
};
