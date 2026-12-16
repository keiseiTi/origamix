import { resolveRequestURL } from './app/request';
import { navigateEnginePage } from './page-navigation';
import {
  assertRuntimeField,
  assertRuntimeMethod,
  commitMaterialProps,
  runtimeCapability,
} from './material-state';
import type { FlowExecuteContext, LogicNodes } from './core/types';
import { isFlowNodeProps, type FlowNodeProps, type RuntimeFlowNodeType } from '@origamix/shared';

import { executeHyperValue, resolveHyperContext } from './execute';

type Context = FlowExecuteContext<Record<string, unknown>>;
type NodeContext<T extends RuntimeFlowNodeType> = Omit<Context, 'data'> & {
  data: FlowNodeProps<T>;
};
type NodeHandlers = {
  [T in RuntimeFlowNodeType]: (context: NodeContext<T>) => unknown;
};

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const requestRecord = (value: unknown, field: string): Record<string, unknown> => {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`${field} must resolve to an object`);
  return record(value);
};

const safeKey = (value: string): boolean =>
  !['__proto__', 'prototype', 'constructor'].includes(value);

const elementId = (context: Context, value: unknown): string | undefined =>
  typeof value === 'string' && safeKey(value) && Object.hasOwn(context.engine.elements, value)
    ? value
    : undefined;

const portal =
  (open: boolean) =>
  (context: NodeContext<'openModalDrawer' | 'closeModalDrawer'>): void => {
    const id = elementId(context, context.data.elementId);
    if (id && runtimeCapability(context.engine, id)?.role === 'overlay')
      commitMaterialProps(context.engine, { [id]: { open } });
  };

const bindings = new WeakMap<Context['engine'], Map<string, () => void>>();
const bindProperty = (engine: Context['engine'], id: string, prop: string, reference?: string) => {
  const key = id + ':' + prop;
  let active = bindings.get(engine);
  active?.get(key)?.();
  active?.delete(key);
  if (!reference || !engine.app) return;
  if (!active) {
    const listeners = new Map<string, () => void>();
    bindings.set(engine, listeners);
    active = listeners;
    engine.signal.addEventListener(
      'abort',
      () => {
        listeners.forEach((stop) => stop());
        bindings.delete(engine);
      },
      { once: true },
    );
  }
  const refresh = () => {
    const value = resolveHyperContext({ engine, data: {} }, reference);
    commitMaterialProps(engine, { [id]: { [prop]: value } });
  };
  active.set(key, engine.app.store.subscribe(reference.split('.')[1]!, refresh));
};

/** Declarative actions shared by preview and generated projects. */
const handlers: NodeHandlers = {
  setElementProps: async (context) => {
    const { engine, data } = context;
    const changes: Record<string, Record<string, unknown>> = {};
    for (const setter of data.setters) {
      const id = elementId(context, setter.elementId);
      if (
        id &&
        typeof setter.propName === 'string' &&
        setter.propName &&
        safeKey(setter.propName)
      ) {
        assertRuntimeField(engine, id, setter.propName, true);
        changes[id] = {
          ...changes[id],
          [setter.propName]: await executeHyperValue(context, setter.value),
        };
      }
    }
    if (context.signal?.aborted || engine.disposed) return;
    for (const { elementId: id, propName, value, follow } of data.setters) {
      if (!Object.hasOwn(changes, id) || !Object.hasOwn(changes[id]!, propName)) continue;
      const reference =
        follow && value.type === 'contextValue' && value.value.startsWith('app.')
          ? value.value
          : undefined;
      if (reference) changes[id]![propName] = resolveHyperContext({ engine, data: {} }, reference);
      bindProperty(engine, id, propName, reference);
    }
    commitMaterialProps(engine, changes);
  },
  visibleElement: async (context) => {
    const { engine, data } = context;
    const ids = data.elementIds
      .map((id) => elementId(context, id))
      .filter((id): id is string => Boolean(id));
    const visible = await executeHyperValue(context, data.value);
    if (context.signal?.aborted || engine.disposed) return;
    if (visible === false) engine.hiddenElements(ids);
    else engine.showElements(ids);
  },
  setGlobalVariable: async (context) => {
    const entries = context.data.setters;
    const changes: [string, unknown][] = [];
    const appChanges: [string, unknown][] = [];
    for (const setter of entries)
      if (typeof setter.name === 'string' && setter.name && safeKey(setter.name))
        (setter.scope === 'app' ? appChanges : changes).push([
          setter.name,
          await executeHyperValue(context, setter.value),
        ]);
    if (context.signal?.aborted || context.engine.disposed) return;
    if (appChanges.length) {
      if (!context.engine.app) throw new Error('缺少应用上下文');
      context.engine.app.store.setMany(Object.fromEntries(appChanges));
    }
    for (const [name, value] of changes) context.engine.setGlobalVariable(name, value);
  },
  emitElementAction: async (context) => {
    const results: Promise<PromiseSettledResult<unknown>>[] = [];
    for (const setter of context.data.setters) {
      const id = elementId(context, setter.elementId);
      if (!id || typeof setter.methodName !== 'string' || !safeKey(setter.methodName)) continue;
      assertRuntimeMethod(context.engine, id, setter.methodName);
      const values = context.engine.getContextValue(id);
      if (!values || !Object.hasOwn(values, setter.methodName)) continue;
      const method = values[setter.methodName];
      if (typeof method !== 'function') continue;
      const value = await executeHyperValue(context, setter.value);
      if (context.signal?.aborted || context.engine.disposed) return;
      results.push(
        Promise.resolve()
          .then(() => method(value))
          .then(
            (value) => ({ status: 'fulfilled', value }),
            (reason: unknown) => ({ status: 'rejected', reason }),
          ),
      );
    }
    const settled = await Promise.all(results);
    const failed = settled.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
    return settled;
  },
  openModalDrawer: portal(true),
  closeModalDrawer: portal(false),
  condition: async (context) => Boolean(await executeHyperValue(context, context.data.judgment)),
  interfaceRequest: async (context) => {
    let started: number | undefined;
    let timeout: AbortSignal | undefined;
    let requestSignal: AbortSignal | undefined;
    let requestMethod: string | undefined;
    const configuredAt = context.observeRequest ? performance.now() : 0;
    try {
      const { data } = context;
      const contract = data.apiContract;
      const matches = (value: unknown) => {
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
      if (contract?.mockJson !== undefined) {
        const sample: unknown = JSON.parse(contract.mockJson);
        if (!matches(sample)) throw new Error('模拟响应与 API 契约不匹配');
        context.observeRequest?.({
          status: 'completed',
          statusCode: 200,
          method: data.method.toUpperCase(),
          durationMs: performance.now() - configuredAt,
        });
        return { ok: true, status: 200, data: sample, error: null };
      }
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
      const text = await response.text();
      let result: unknown = text;
      try {
        result = text ? JSON.parse(text) : null;
      } catch {
        /* Preserve text responses as data. */
      }
      if (response.ok && !matches(result)) {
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
  },
  navigatePage: (context) => {
    if (!context.signal?.aborted && !context.engine.disposed)
      navigateEnginePage(context.engine, context.data.pageId);
  },
  customJS: (context) => executeHyperValue(context, context.data.value, true),
};

// The Engine accepts untyped data. Validate it before entering a typed handler.
const registerNode =
  <T extends RuntimeFlowNodeType>(type: T) =>
  (context: Context): unknown => {
    const data = context.data;
    if (!isFlowNodeProps(type, data)) throw new Error(`Invalid flow node properties: ${type}`);
    return handlers[type]({ ...context, data });
  };

export const logicNodes: LogicNodes = Object.fromEntries(
  (Object.keys(handlers) as RuntimeFlowNodeType[]).map((type) => [type, registerNode(type)]),
);

/** Direct evaluators may report errors; the production dispatcher consumes rejections. */
export const createLogicNodes = (onError?: (error: unknown) => void): LogicNodes => {
  if (!onError) return logicNodes;
  const stopped = new WeakSet<object>();
  return Object.fromEntries(
    Object.entries(logicNodes).map(([type, handler]) => [
      type,
      async (context: Context) => {
        const run = context.lastReturnedVal;
        if (run && stopped.has(run)) return;
        try {
          return await handler(context);
        } catch (error) {
          if (run) stopped.add(run);
          onError(error);
          return undefined;
        }
      },
    ]),
  );
};
