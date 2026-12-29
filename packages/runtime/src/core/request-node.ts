import { readResponse } from './app/project-request';
import type { FlowNodeProps, HyperValue } from '@origamix/shared';
import type { FlowExecuteContext } from './types';
import { resolveRequestURL } from './app/request';
import { executeHyperValue } from './execute';

const requestRecord = (value: unknown, field: string): Record<string, unknown> => {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`${field} must resolve to an object`);
  return value as Record<string, unknown>;
};

const matchesContract = (
  contract: FlowNodeProps<'interfaceRequest'>['apiContract'],
  value: unknown,
) => {
  if (!contract) return true;
  const row = (item: unknown) =>
    item !== null &&
    typeof item === 'object' &&
    !Array.isArray(item) &&
    contract.required.every((key) => Object.hasOwn(item, key));
  if (contract.response === 'array')
    return Array.isArray(value) && (!contract.required.length || value.every(row));
  return (contract.response === 'any' && !contract.required.length) || row(value);
};

type RequestData = FlowNodeProps<'interfaceRequest'>;
type RequestContext = FlowExecuteContext<RequestData>;
type CatalogRequest = Extract<RequestData, { apiId: string }>;

const resolveCatalogInput = async (context: RequestContext, data: CatalogRequest) => {
  const resolve = async (entries: Record<string, HyperValue> = {}) => {
    const result: Record<string, unknown> = Object.create(null);
    for (const [key, value] of Object.entries(entries))
      result[key] = await executeHyperValue(context, value);
    return result;
  };
  if (data.bodyParams && data.bodyFields) throw new Error('请求体绑定重复');
  return {
    path: await resolve(data.pathParams),
    query: await resolve(data.queryParams),
    header: await resolve(data.headers),
    body: data.bodyParams
      ? await executeHyperValue(context, data.bodyParams)
      : data.bodyFields
        ? await resolve(data.bodyFields)
        : undefined,
  };
};

const prepareCustomRequest = async (context: RequestContext) => {
  const { data } = context;
  if ('apiId' in data) throw new Error('请选择自定义请求');
  const app = context.engine.app;
  const url = (app?.resolveURL ?? resolveRequestURL)(
    String(await executeHyperValue(context, data.url)),
  );
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw new Error('请求地址必须使用 HTTP 或 HTTPS');
  const method = String(data.method ?? 'get').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method))
    throw new Error('不支持的请求方法');
  for (const [key, value] of Object.entries(
    requestRecord(await executeHyperValue(context, data.queryParams), 'queryParams'),
  ))
    url.searchParams.set(key, typeof value === 'string' ? value : JSON.stringify(value));
  const headers = new Headers();
  for (const [key, value] of Object.entries(
    requestRecord(await executeHyperValue(context, data.headers), 'headers'),
  )) {
    if (typeof value !== 'string') throw new Error('Header values must be strings');
    headers.set(key, value);
  }
  const body = await executeHyperValue(context, data.bodyParams);
  if (method !== 'GET' && body !== null && body !== undefined && !headers.has('content-type'))
    headers.set('content-type', 'application/json');
  return { app, url, method, headers, body };
};

// Both transports apply the same contract and report only request metadata.
const finishRequest = (
  context: RequestContext,
  method: string | undefined,
  started: number,
  result: { ok: boolean; status: number; data: unknown; error: string | null },
) => {
  const mismatch = result.ok && !matchesContract(context.data.apiContract, result.data);
  context.observeRequest?.({
    status: mismatch ? 'configuration_error' : result.ok ? 'completed' : 'http_error',
    method,
    statusCode: result.status,
    durationMs: performance.now() - started,
  });
  return mismatch
    ? { ok: false, status: result.status, data: null, error: '响应与 API 契约不匹配' }
    : result;
};

const failureStatus = (
  error: unknown,
  timeout?: AbortSignal,
  signal?: AbortSignal,
  parent?: AbortSignal,
) => {
  if (
    (timeout?.aborted && signal?.reason === timeout.reason) ||
    (error instanceof Error && error.name === 'TimeoutError')
  )
    return 'timeout';
  if (signal?.aborted || parent?.aborted) return 'cancelled';
  return signal ? 'network_error' : 'configuration_error';
};

export const interfaceRequest = async (context: RequestContext) => {
  let started: number | undefined;
  let timeout: AbortSignal | undefined;
  let requestSignal: AbortSignal | undefined;
  let requestMethod: string | undefined;
  const configuredAt = context.observeRequest ? performance.now() : 0;
  try {
    const { data } = context;
    const contract = data.apiContract;
    if (contract?.mockJson !== undefined) {
      const sample: unknown = JSON.parse(contract.mockJson);
      if (!matchesContract(contract, sample)) throw new Error('模拟响应与 API 契约不匹配');
      context.observeRequest?.({
        status: 'completed',
        statusCode: 200,
        method:
          'apiId' in data ? context.engine.app?.apiMethod(data.apiId) : data.method.toUpperCase(),
        durationMs: performance.now() - configuredAt,
      });
      return { ok: true, status: 200, data: sample, error: null };
    }
    if ('apiId' in data) {
      const app = context.engine.app;
      if (!app) throw new Error('缺少项目接口上下文');

      const input = await resolveCatalogInput(context, data);
      requestSignal = context.signal ?? context.engine.signal;
      requestMethod = app.apiMethod(data.apiId);
      started = performance.now();
      const result = await app.apiRequest(data.apiId, input, requestSignal);

      return finishRequest(context, requestMethod, started, result);
    }
    const { app, url, method, headers, body } = await prepareCustomRequest(context);
    timeout = app ? undefined : AbortSignal.timeout(10000);
    const pageSignal = context.signal ?? context.engine.signal;
    requestSignal = timeout ? AbortSignal.any([pageSignal, timeout]) : pageSignal;
    requestMethod = method;
    if (context.observeRequest) started = performance.now();
    const options: RequestInit = {
      method,
      headers,
      credentials: data.credentials ?? (app ? undefined : 'omit'),
      redirect: 'error',
      signal: requestSignal,
      ...(method !== 'GET' && body !== null && body !== undefined
        ? { body: JSON.stringify(body) }
        : {}),
    };
    const response = await (app
      ? app.request(url.toString(), options)
      : fetch(url.toString(), options));
    const result = await readResponse(response);

    return finishRequest(context, method, started ?? configuredAt, {
      ok: response.ok,
      status: response.status,
      data: result,
      error: response.ok ? null : `HTTP ${response.status}`,
    });
  } catch (error) {
    const status = failureStatus(error, timeout, requestSignal, context.signal);
    context.observeRequest?.({
      status,
      method: requestMethod,
      durationMs: performance.now() - (started ?? configuredAt),
    });
    return {
      ok: false,
      status: 0,
      data: null,
      error: error instanceof Error ? error.message : '接口请求失败',
    };
  }
};
