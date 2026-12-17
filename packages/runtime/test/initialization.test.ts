import { afterEach, expect, it, vi } from 'vitest';
import { defaultApplicationConfig, getFlowNodeManifest } from '@origamix/shared';
import { createOrigamixApp } from '@/core/app/create-app';

afterEach(() => vi.unstubAllGlobals());

const restore = () => {
  const config = defaultApplicationConfig();
  config.auth.enabled = true;
  config.variables = [{ name: 'user', type: 'object', defaultValue: 'null' }];
  config.onInit = {
    flow: {
      startId: 'start',
      nodes: {
        start: { id: 'start', type: 'start', props: {}, prev: [], next: ['session'] },
        session: {
          id: 'session',
          type: 'interfaceRequest',
          props: {
            ...getFlowNodeManifest('interfaceRequest')!.defaultProps,
            url: { type: 'string', value: '/custom-session' },
          },
          prev: ['start'],
          next: ['check'],
        },
        check: {
          id: 'check',
          type: 'condition',
          props: {
            judgment: { type: 'contextValue', value: 'result.session.ok' },
            condition: [{ value: true, nextNode: 'user' }],
          },
          prev: ['session'],
          next: ['user'],
        },
        user: {
          id: 'user',
          type: 'setGlobalVariable',
          props: {
            setters: [
              {
                name: 'user',
                scope: 'app',
                value: { type: 'contextValue', value: 'result.session.data.user' },
              },
            ],
          },
          prev: ['check'],
          next: ['restore'],
        },
        restore: {
          id: 'restore',
          type: 'customJS',
          props: {
            value: {
              type: 'function',
              value: {
                params: [{ name: 'data', value: 'result.session.data' }],
                body: "app.auth.setToken(data.key); if(data.fail) throw new Error('failed');",
              },
            },
          },
          prev: ['user'],
          next: [],
        },
      },
    },
  };
  return createOrigamixApp(config, { origin: 'https://demo.test' });
};
it('runs the configured session flow once and shares its results across pages', async () => {
  const send = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ key: 'test', user: { id: 1 } }));
  vi.stubGlobal('fetch', send);
  const app = restore();
  const pending = app.initialize();
  expect(app.status).toBe('initializing');
  expect(app.initialize()).toBe(pending);
  await pending;
  await app.initialize();
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0]?.[0]).toBe('https://demo.test/custom-session');
  expect(app.status).toBe('ready');
  expect(app.auth.isAuthenticated()).toBe(true);
  expect(app.store.get('user')).toEqual({ id: 1 });
  app.dispose();
});
it('rolls back partial state, retries failed requests and accepts anonymous sessions', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ user: { id: 1 }, key: 'test', fail: true }))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 401 })),
  );
  const app = restore();
  await expect(app.initialize()).rejects.toThrow('failed');
  expect(app.status).toBe('error');
  expect(app.auth.isAuthenticated()).toBe(false);
  expect(app.store.get('user')).toBeNull();
  await expect(app.initialize()).rejects.toThrow('初始化请求失败');
  await expect(app.initialize()).rejects.toThrow('初始化请求失败');
  await app.initialize();
  expect(app.status).toBe('ready');
  expect(app.auth.isAuthenticated()).toBe(false);
  app.dispose();
});
it('cancels initialization even when an async handler does not settle', async () => {
  let signal: AbortSignal | null | undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((_, options) => {
      signal = options?.signal;
      return new Promise(() => {});
    }),
  );
  const app = restore();
  const pending = app.initialize();
  await vi.waitFor(() => expect(signal).toBeDefined());
  app.dispose();
  expect(signal?.aborted).toBe(true);
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(app.status).toBe('disposed');
});

it('isolates simulated sessions and excludes workbench requests and browser credentials', async () => {
  const config = defaultApplicationConfig();
  config.auth.enabled = true;
  config.request.baseURL = 'https://api.example.test/';
  config.request.credentials = 'include';
  const preview = { workbenchOrigin: 'https://workbench.example.test', simulateLogin: true };
  const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 401 }));
  vi.stubGlobal('fetch', send);
  const app = createOrigamixApp(config, { preview });
  await app.initialize();
  expect(app.auth.isAuthenticated()).toBe(true);
  await expect(app.request(preview.workbenchOrigin + '/data')).rejects.toThrow('工作台');
  expect(send).not.toHaveBeenCalled();
  await app.request('/profile', { credentials: 'include' });
  expect(send.mock.calls[0]![1]!.credentials).toBe('omit');
  expect(new Headers(send.mock.calls[0]![1]!.headers).has('Authorization')).toBe(false);
  expect(app.auth.isAuthenticated()).toBe(false);
  app.dispose();
  const next = createOrigamixApp(config, { preview: { ...preview, simulateLogin: false } });
  await next.initialize();
  expect(next.auth.isAuthenticated()).toBe(false);
  next.dispose();
});
