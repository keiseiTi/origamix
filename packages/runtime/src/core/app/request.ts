import type { ApplicationConfig } from '@origamix/shared';

export type RequestTransport = (
  url: string,
  options: RequestInit & { signal: AbortSignal },
  apiId?: string,
) => Promise<Response>;

// A user-supplied transport can ignore abort. Never wait on it after the session ends.
export const untilAborted = async <T>(work: Promise<T>, signal: AbortSignal) => {
  let stop: () => void;
  const aborted = new Promise<never>((_, reject) => {
    stop = () => reject(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) stop();
  });
  try {
    return await Promise.race([work, aborted]);
  } finally {
    signal.removeEventListener('abort', stop!);
  }
};

const validURL = (url: URL) => {
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw new Error('请求地址必须使用 HTTP 或 HTTPS');
  return url;
};

export const resolveRequestURL = (path: string, base?: URL) => {
  if (/^https?:\/\//i.test(path)) return validURL(new URL(path));
  if (!base || /^(?:\/\/|[a-z][a-z\d+.-]*:)|\\/i.test(path) || !path.trim())
    throw new Error('请配置有效的 HTTP(S) 地址或应用 BaseURL');
  const url = validURL(new URL(path.replace(/^\//, ''), base));
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname))
    throw new Error('请求路径超出 BaseURL');
  return url;
};

export const createTransport = (
  { request, auth }: ApplicationConfig,
  signal: AbortSignal,
  origin?: string,
  workbenchOrigin?: string,
  transport?: RequestTransport,
) => {
  const base =
    origin || /^https?:/i.test(request.baseURL)
      ? validURL(new URL(request.baseURL, origin))
      : undefined;
  if (base && !base.pathname.endsWith('/')) base.pathname += '/';
  let token = '',
    authenticated = false,
    generation = 0;

  const listeners = new Set<() => void>();
  const change = (next: string, active: boolean) => {
    signal.throwIfAborted();
    token = next;
    generation++;
    if (authenticated === active) return;
    authenticated = active;
    listeners.forEach((listener) => listener());
  };
  signal.addEventListener(
    'abort',
    () => {
      token = '';
      authenticated = false;
      listeners.clear();
    },
    { once: true },
  );
  const clear = () => change('', false);

  const session = Object.freeze({
    isAuthenticated: () => authenticated,
    setToken: (value: string) => {
      if (
        !auth.enabled ||
        auth.mode !== 'token' ||
        typeof value !== 'string' ||
        !/^([!-~]+)$/.test(value)
      )
        throw new Error('请检查 Token 认证配置和凭证');
      change(value, true);
    },
    setAuthenticated: (value: boolean) => {
      if (!auth.enabled || auth.mode !== 'cookie' || typeof value !== 'boolean')
        throw new Error('请检查 Cookie 认证配置');
      change('', value);
    },
    clear,
    subscribe: (listener: () => void) => {
      signal.throwIfAborted();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  });

  const send = async (
    url: URL,
    options: RequestInit = {},
    service?: { apiId: string; inherit: boolean; login: boolean; path: string },
  ) => {
    if (workbenchOrigin !== undefined && url.origin === workbenchOrigin)
      throw new Error('应用预览不能访问工作台地址');
    const method = (options.method ?? 'GET').toUpperCase();
    const trusted = service
      ? service.inherit
      : !!base &&
        url.origin === base.origin &&
        url.pathname.startsWith(base.pathname) &&
        !/%(?:2f|5c|25)/i.test(url.pathname);
    const path = service
      ? service.path
      : trusted && base
        ? url.pathname.slice(base.pathname.length - 1)
        : '';
    const matches = auth.rules.some((rule) => {
      if (rule.method && rule.method !== method) return false;
      if (!rule.path.endsWith('/**')) return rule.path === path;
      const prefix = rule.path.slice(0, -3);
      return path === prefix || path.startsWith(prefix + '/');
    });
    const protectedRequest =
      trusted &&
      !service?.login &&
      auth.enabled &&
      (auth.policy === 'include' ? matches : !matches);
    const headers = new Headers();
    if (trusted) for (const entry of request.headers) headers.set(entry.name, entry.value);
    new Headers(options.headers).forEach((value, key) => headers.set(key, value));
    if (!transport && protectedRequest && auth.mode === 'token' && token)
      headers.set(auth.header, auth.prefix ? auth.prefix + ' ' + token : token);
    const epoch = generation;
    const combined = AbortSignal.any([signal, ...(options.signal ? [options.signal] : [])]);
    combined.throwIfAborted();
    const init: RequestInit & { signal: AbortSignal } = {
      ...options,
      headers,
      method,
      credentials:
        !transport && trusted && workbenchOrigin === undefined
          ? (options.credentials ?? request.credentials)
          : 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      signal: combined,
    };
    const pending = transport
      ? transport(url.toString(), init, service?.apiId)
      : fetch(url.toString(), init);
    const response = await untilAborted(pending, combined);
    combined.throwIfAborted();
    if (
      epoch === generation &&
      protectedRequest &&
      auth.unauthorizedStatus.includes(response.status)
    )
      clear();
    return response;
  };

  return {
    signal,
    epoch: () => generation,
    auth: session,
    simulateLogin: () => change('', true),
    resolveURL: (path: string) => resolveRequestURL(path, base),
    timeout: request.timeout,
    send,
  };
};
