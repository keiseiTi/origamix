import type { FlowNodeProps } from '@origamix/shared';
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

const prepareRequest = async (context: FlowExecuteContext<FlowNodeProps<'interfaceRequest'>>) => {
  const { data } = context;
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

const readResponse = async (response: Response): Promise<unknown> => {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return text;
  }
};

export const interfaceRequest = async (
  context: FlowExecuteContext<FlowNodeProps<'interfaceRequest'>>,
) => {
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
        method: data.method.toUpperCase(),
        durationMs: performance.now() - configuredAt,
      });
      return { ok: true, status: 200, data: sample, error: null };
    }
    const { app, url, method, headers, body } = await prepareRequest(context);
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
    if (response.ok && !matchesContract(contract, result)) {
      context.observeRequest?.({
        status: 'configuration_error',
        method,
        statusCode: response.status,
        durationMs: performance.now() - (started ?? configuredAt),
      });
      return { ok: false, status: response.status, data: null, error: '响应与 API 契约不匹配' };
    }
    context.observeRequest?.({
      status: response.ok ? 'completed' : 'http_error',
      statusCode: response.status,
      method,
      durationMs: performance.now() - (started ?? configuredAt),
    });
    return {
      ok: response.ok,
      status: response.status,
      data: result,
      error: response.ok ? null : `HTTP ${response.status}`,
    };
  } catch (error) {
    const status =
      (timeout?.aborted && requestSignal?.reason === timeout.reason) ||
      (error instanceof Error && error.name === 'TimeoutError')
        ? 'timeout'
        : context.signal?.aborted
          ? 'cancelled'
          : requestSignal
            ? 'network_error'
            : 'configuration_error';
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
