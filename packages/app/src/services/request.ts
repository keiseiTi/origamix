import { isProductionWeb, createWebSession } from './web-session';
import { isApiResultEnvelope, type BackendStatus } from '@origamix/shared';

export interface ApiConnection {
  baseUrl: string;
  token: string;
  serviceInstanceId: string;
  /** A host may reject a stale tab if the browser session has switched accounts. */
  accountId?: string;
}

export class BackendConnectionChangedError extends Error {
  constructor() {
    super('后端连接已更新，请确认操作结果后重试');
    this.name = 'BackendConnectionChangedError';
  }
}
export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly code: number,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

/** Only a definitive client rejection can retire an unresolved mutation. */
export const isMutationRejected = (error: unknown): boolean =>
  error instanceof ApiRequestError &&
  error.status >= 400 &&
  error.status < 500 &&
  error.status !== 408 &&
  error.code < 500;

const authorityHeaders = (current: ApiConnection) => ({
  ...(current.accountId ? { 'x-origamix-account': current.accountId } : {}),
  ...(current.token ? { Authorization: `Bearer ${current.token}` } : {}),
  ...(current.serviceInstanceId ? { 'x-origamix-service': current.serviceInstanceId } : {}),
});

const fetchWithConnection = async (
  current: ApiConnection,
  path: string,
  body: string,
  signal?: AbortSignal,
): Promise<Response> =>
  fetch(`${current.baseUrl}${path}`, {
    method: 'POST',
    cache: 'no-store',
    body,
    signal,
    headers: { ...authorityHeaders(current), 'content-type': 'application/json' },
  });

export interface HttpClientOptions {
  getConnection: () => Promise<ApiConnection>;
  onStatusChanged?: (listener: (status: BackendStatus) => void) => () => void;
  onResponse?: (response: Response) => void;
}

export const createHttpClient = (options?: HttpClientOptions) => {
  // Only the built-in host owns the browser login cookie and logout endpoint.
  const webSession = options ? undefined : createWebSession();
  const canRefresh = () => options !== undefined || Boolean(window.api?.backend?.getConnection);
  const observeResponse = (response: Response) => {
    if (options) options.onResponse?.(response);
    else webSession?.observeWebSession(response);
  };
  let connection: ApiConnection | undefined;
  let pendingConnection: Promise<ApiConnection> | undefined;
  let connectionGeneration = 0;
  let streams = new AbortController();
  let backendAvailable = true;
  const statusListeners = new Set<(status: BackendStatus) => void>();
  const invalidateConnection = () => {
    connectionGeneration += 1;
    const previous = streams;
    streams = new AbortController();
    connection = undefined;
    pendingConnection = undefined;
    previous.abort(new BackendConnectionChangedError());
  };
  const subscribeBackendStatus = (listener: (status: BackendStatus) => void): (() => void) => {
    statusListeners.add(listener);
    return () => {
      statusListeners.delete(listener);
    };
  };
  const subscribeBackendReady = (listener: () => void): (() => void) =>
    subscribeBackendStatus((status) => {
      if (status === 'ready') listener();
    });

  /** One owned subscription in App. Events carry status only, never credentials. */
  const startWatching = (): (() => void) => {
    let active = true;
    const receive = (status: BackendStatus) => {
      if (!active) return;
      invalidateConnection();
      backendAvailable = status !== 'restarting';
      const generation = connectionGeneration;
      if (status !== 'ready') {
        for (const listener of statusListeners) listener(status);
        return;
      }
      void getApiConnection()
        .then(() => {
          if (active && generation === connectionGeneration)
            for (const listener of statusListeners) listener('ready');
        })
        .catch(() => {
          if (active && generation === connectionGeneration) {
            backendAvailable = true;
            for (const listener of statusListeners) listener('unavailable');
          }
        });
    };
    const unsubscribe = options
      ? options.onStatusChanged?.(receive)
      : window.api?.backend?.onStatusChanged?.(receive);
    return () => {
      active = false;
      unsubscribe?.();
    };
  };

  let watchers = 0;
  let stopWatching: (() => void) | undefined;
  const watchBackendConnection = () => {
    if (!watchers) stopWatching = startWatching();
    watchers++;
    let watching = true;
    return () => {
      if (!watching) return;
      watching = false;
      if (--watchers === 0) {
        stopWatching?.();
        stopWatching = undefined;
        invalidateConnection();
        backendAvailable = true;
      }
    };
  };
  const getApiConnection = async (forceRefresh = false): Promise<ApiConnection> => {
    if (forceRefresh) invalidateConnection();
    if (!backendAvailable) throw new Error('后端正在重启或暂时不可用，请稍后重试');
    if (connection) return connection;
    if (pendingConnection) return pendingConnection;
    const generation = connectionGeneration;
    const load = async (): Promise<ApiConnection> => {
      let next = options
        ? await options.getConnection()
        : await window.api?.backend?.getConnection?.();
      if (generation !== connectionGeneration) throw new BackendConnectionChangedError();
      if (!options && !next && (import.meta.env.DEV || isProductionWeb())) {
        // The Web host authenticates the same-origin browser proxy.
        next = { baseUrl: '/api/v1', token: '', serviceInstanceId: '' };
      }
      if (!next) throw new Error('当前环境不支持本地服务，请在桌面应用中打开。');
      connection = next;
      return next;
    };
    pendingConnection = load().finally(() => {
      if (generation === connectionGeneration) pendingConnection = undefined;
    });
    return pendingConnection;
  };

  const refreshBackendConnection = async (): Promise<ApiConnection> => {
    return getApiConnection(true);
  };

  const sendRequest = async <T>(
    path: string,
    data: object = {},
    validate?: (value: unknown) => value is T,
    signal?: AbortSignal,
    reconnectRead = false,
  ): Promise<T> => {
    const body = JSON.stringify(data);
    let generation = connectionGeneration;
    const current = await getApiConnection();
    signal?.throwIfAborted();
    assertCurrent(generation);
    let response: Response;
    try {
      response = await fetchWithConnection(current, path, body, signal);
    } catch (error) {
      // Do not replay a mutation after an ambiguous network failure. Clearing the
      // dead connection lets an explicit retry/SSE reconnect obtain fresh authority.
      if (!signal?.aborted && canRefresh() && generation === connectionGeneration)
        invalidateConnection();
      throw error;
    }
    assertCurrent(generation);
    if (response.status === 401 && canRefresh()) {
      const refreshing = refreshBackendConnection();
      generation = connectionGeneration;
      const refreshed = await refreshing;
      signal?.throwIfAborted();
      assertCurrent(generation);
      if (refreshed.accountId !== current.accountId) throw new BackendConnectionChangedError();
      if (
        refreshed.serviceInstanceId !== current.serviceInstanceId ||
        refreshed.baseUrl !== current.baseUrl ||
        refreshed.token !== current.token
      ) {
        if (!reconnectRead) throw new BackendConnectionChangedError();
        response = await fetchWithConnection(refreshed, path, body, signal);
      }
    }
    assertCurrent(generation);
    observeResponse(response);
    const result = await response.json();
    signal?.throwIfAborted();
    assertCurrent(generation);
    if (!isApiResultEnvelope(result))
      throw new ApiRequestError('服务返回格式无效', 500, response.status);
    if (!result.success)
      throw new ApiRequestError(
        result.message ?? '请求失败',
        result.code,
        response.status,
        result.details,
      );
    if (validate && !validate(result.data))
      throw new ApiRequestError('服务返回数据无效', 500, response.status);
    return result.data as T;
  };

  const request = <T>(
    path: string,
    data: object = {},
    validate?: (value: unknown) => value is T,
    signal?: AbortSignal,
  ): Promise<T> => sendRequest(path, data, validate, signal);

  const readRequest = <T>(
    path: string,
    data: object = {},
    validate?: (value: unknown) => value is T,
    signal?: AbortSignal,
  ): Promise<T> => sendRequest(path, data, validate, signal, true);

  const assertCurrent = (generation: number) => {
    if (generation !== connectionGeneration || !backendAvailable)
      throw new BackendConnectionChangedError();
  };
  const openEventStream = async (
    path: string,
    lastEventId: number,
    signal: AbortSignal,
    refresh: boolean,
  ) => {
    const pending = getApiConnection(refresh);
    const generation = connectionGeneration;
    const current = await pending;
    assertCurrent(generation);
    signal.throwIfAborted();
    const streamSignal = AbortSignal.any([signal, streams.signal]);
    const response = await fetch(current.baseUrl + path, {
      signal: streamSignal,
      headers: {
        ...authorityHeaders(current),
        ...(lastEventId >= 0 ? { 'last-event-id': String(lastEventId) } : {}),
        Accept: 'text/event-stream',
      },
    });
    assertCurrent(generation);
    signal.throwIfAborted();
    observeResponse(response);
    return {
      response,
      streamSignal,
      refreshRequired: response.status === 401 && canRefresh() && !refresh,
    };
  };
  const download = async (path: string, data: object) => {
    const generation = connectionGeneration;
    const current = await getApiConnection();
    assertCurrent(generation);
    const response = await fetchWithConnection(current, path, JSON.stringify(data));
    assertCurrent(generation);
    observeResponse(response);
    const blob = await response.blob();
    assertCurrent(generation);
    return { response, blob };
  };
  return {
    request,
    readRequest,
    getApiConnection,
    refreshBackendConnection,
    subscribeBackendReady,
    subscribeBackendStatus,
    watchBackendConnection,
    download,
    openEventStream,
    webSession,
  };
};
export type HttpClient = ReturnType<typeof createHttpClient>;
export const defaultHttpClient = createHttpClient();
export const { request, readRequest, getApiConnection, watchBackendConnection } = defaultHttpClient;
