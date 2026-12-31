import { createOrigamixApp } from '@/core/app/create-app';
import { defaultApplicationConfig } from '@origamix/shared';
import { createObservation, type RuntimeObservation } from '@/core/observation';
import { SCHEMA_VERSION } from '@origamix/shared';
import { installMaterialState } from '@/core/material-state';
import { createEngine } from '@/core/engine';
import { withFlowEngine } from '@/core/flow';
import type { RuntimeSchema as Schema } from '@/core/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flowNodeManifests, getFlowNodeManifest } from '@origamix/shared';
import { createLogicNodes, logicNodes } from '@/core/logic-nodes';
import { executeHyperValue, resolveHyperContext } from '@/core/execute';

const schema: Schema = {
  elements: {
    root: { type: 'container', props: {} },
    button: { type: 'button', props: {} },
    form: { type: 'form', props: {} },
    modal: { type: 'modal', props: {} },
  },
  layout: { root: 'root', structure: { root: ['button', 'form', 'modal'] } },
  extensions: { origamix: { schemaVersion: SCHEMA_VERSION } },
  flows: {},
  bindElements: [],
  context: { globalVariables: [] },
};
afterEach(() => vi.unstubAllGlobals());

describe('declarative event execution', () => {
  it('runs a join once after both predecessors and reports a rejected material method', async () => {
    const source: Schema = {
      ...schema,
      flows: {
        flow: {
          startId: 'start',
          nodes: {
            start: { id: 'start', type: 'start', props: {}, prev: [], next: ['left', 'right'] },
            left: {
              id: 'left',
              type: 'record',
              props: { label: 'left' },
              prev: ['start'],
              next: ['join'],
            },
            right: {
              id: 'right',
              type: 'record',
              props: { label: 'right' },
              prev: ['start'],
              next: ['join'],
            },
            join: {
              id: 'join',
              type: 'emitElementAction',
              props: {
                setters: [
                  {
                    elementId: 'form',
                    methodName: 'validateFields',
                    value: { type: 'null', value: null },
                  },
                ],
              },
              prev: ['left', 'right'],
              next: ['after'],
            },
            after: {
              id: 'after',
              type: 'record',
              props: { label: 'after' },
              prev: ['join'],
              next: [],
            },
          },
        },
      },
      bindElements: [{ id: 'button', event: 'onClick', flowId: 'flow' }],
    };
    const engine = createEngine(source);
    const visited: unknown[] = [];
    const rejection = new Error('Form validation failed');
    engine.setContextValue('form', {
      validateFields: async () => {
        visited.push('join');
        throw rejection;
      },
    });
    const onError = vi.fn();
    withFlowEngine({
      engine,
      schema: source,
      onError,
      logicNodes: {
        ...logicNodes,
        start: () => undefined,
        record: ({ data }) => visited.push(data.label),
      },
    });
    await expect(engine.injectionCallback.button!.onClick![0]!()).rejects.toThrow(rejection);
    expect(visited).toEqual(['left', 'right', 'join']);
    expect(onError).toHaveBeenCalledExactlyOnceWith(rejection);
  });

  it('isolates asynchronous event payloads and enforces business capabilities without mutating the source Schema', async () => {
    const source: Schema = {
      ...structuredClone(schema),
      flows: {
        flow: {
          startId: 'start',
          nodes: {
            start: { id: 'start', type: 'start', props: {}, prev: [], next: ['wait'] },
            wait: {
              id: 'wait',
              type: 'customJS',
              props: {
                value: {
                  type: 'function',
                  value: {
                    params: [{ name: 'payload', value: 'event.payload' }],
                    body: 'return new Promise(resolve => setTimeout(resolve, payload.delay));',
                  },
                },
              },
              prev: ['start'],
              next: ['capture'],
            },
            capture: {
              id: 'capture',
              type: 'setGlobalVariable',
              props: {
                setters: [
                  {
                    name: 'captured',
                    value: { type: 'contextValue', value: 'event.payload.value' },
                  },
                ],
              },
              prev: ['wait'],
              next: [],
            },
          },
        },
      },
      bindElements: [{ id: 'button', event: 'onClick', flowId: 'flow' }],
      context: {
        globalVariables: [{ name: 'config', type: 'object', defaultValue: { nested: true } }],
      },
    };
    const original = JSON.stringify(source);
    const engine = createEngine(source);
    (engine.getGlobalVariable('config') as { nested: boolean }).nested = false;
    const context = { engine, data: {}, lastReturnedVal: {} };
    installMaterialState(engine, {
      button: {
        origamixRuntime: {
          context: {
            variables: [{ name: 'text' }, { name: 'loading' }],
            writable: [{ name: 'text' }, { name: 'loading' }],
            actions: [],
            events: [],
          },
          defaultProps: {},
        },
      },
    });
    const records: RuntimeObservation[] = [];
    withFlowEngine({
      observer: createObservation((record) => {
        records.push(record);
        throw new Error('observer failure');
      }),
      engine,
      schema: source,
      logicNodes: { ...logicNodes, start: () => undefined },
    });

    const captured: unknown[] = [];
    const originalSet = engine.setGlobalVariable.bind(engine);
    engine.setGlobalVariable = (name, value) => {
      captured.push(value);
      originalSet(name, value);
    };
    const trigger = engine.injectionCallback.button!.onClick![0]!;
    trigger({ value: 'first', delay: 20 });
    trigger({ value: 'second', delay: 1 });
    await vi.waitFor(() => expect(captured).toEqual(['second', 'first']));
    expect(() => resolveHyperContext(context, 'state.button.disabled')).toThrow('not readable');
    await expect(
      logicNodes.setElementProps!({
        ...context,
        data: {
          setters: [
            { elementId: 'button', propName: 'disabled', value: { type: 'boolean', value: true } },
          ],
        },
      }),
    ).rejects.toThrow('not writable');
    const publish = engine.getState('button')?.om_setRuntimeState as (
      patch: Record<string, unknown>,
    ) => void;
    publish({ text: 'latest' });
    expect(resolveHyperContext(context, 'state.button.text')).toBe('latest');
    expect(JSON.stringify(source)).toBe(original);
    const interrupted = trigger({ value: 'disposed', delay: 10 });
    engine.dispose();
    await interrupted;
    expect(captured).toEqual(['second', 'first']);
    expect(engine.signal.aborted).toBe(true);
    expect(
      records.flatMap((record) =>
        record.kind === 'flow' && record.status !== 'started'
          ? [[record.executionId, record.status]]
          : [],
      ),
    ).toEqual([
      [2, 'completed'],
      [1, 'completed'],
      [3, 'cancelled'],
    ]);
    expect(JSON.stringify(records)).not.toContain('disposed');
  });

  // Runtime owns page execution; Server cannot verify resolved bindings or code results.
  it('executes the configured property, variable, method and portal actions with scoped data references', async () => {
    expect(Object.keys(logicNodes).sort()).toEqual(
      flowNodeManifests
        .filter((node) => node.type !== 'start')
        .map((node) => node.type)
        .sort(),
    );
    const engine = createEngine(schema);
    installMaterialState(
      engine,
      Object.fromEntries(
        ['container', 'button', 'form', 'modal'].map((type) => [
          type,
          {
            origamixRuntime: {
              role: type === 'modal' ? 'overlay' : 'input',
              valueProp: 'value',
              context: {
                variables: [{ name: 'text' }],
                writable: [{ name: 'text' }, { name: 'disabled' }],
                actions: [{ name: 'resetFields' }],
                events: [],
              },
              defaultProps: {},
            },
          },
        ]),
      ),
    );

    expect(() =>
      logicNodes.setElementProps!({
        engine,
        data: { elementId: 'button', value: { text: 'invalid' } },
      }),
    ).toThrow('Invalid flow node properties');
    expect(engine.elements.button?.props.text).toBeUndefined();
    const context = { engine, data: {}, lastReturnedVal: { request: { data: { text: '完成' } } } };
    await logicNodes.setGlobalVariable!({
      ...context,
      data: { setters: [{ name: 'show', value: { type: 'boolean', value: false } }] },
    });
    await logicNodes.setElementProps!({
      ...context,
      data: {
        setters: [
          {
            elementId: 'button',
            propName: 'text',
            value: { type: 'contextValue', value: 'result.request.data.text' },
          },
        ],
      },
    });
    expect(engine.elements.button?.props.text).toBe('完成');
    expect(
      await logicNodes.condition!({
        ...context,
        data: {
          ...getFlowNodeManifest('condition')!.defaultProps,
          judgment: { type: 'contextValue', value: 'global.show' },
        },
      }),
    ).toBe(false);
    const method = vi.fn();
    engine.setContextValue('form', { resetFields: method });
    await logicNodes.emitElementAction!({
      ...context,
      data: {
        setters: [
          {
            elementId: 'form',
            methodName: 'resetFields',
            value: { type: 'function', value: { params: [], body: 'return ["value"];' } },
          },
          { elementId: 'form', methodName: 'constructor', value: { type: 'null', value: null } },
        ],
      },
    });
    expect(method).toHaveBeenCalledExactlyOnceWith(['value']);
    logicNodes.openModalDrawer!({ ...context, data: { elementId: 'modal' } });
    expect(engine.elements.modal?.props.open).toBe(true);
    logicNodes.closeModalDrawer!({ ...context, data: { elementId: 'modal' } });
    expect(engine.elements.modal?.props.open).toBe(false);
    expect(() => resolveHyperContext(context, 'result.request.__proto__.constructor')).toThrow(
      'Invalid context reference',
    );
    expect(executeHyperValue(context, { type: 'expression', value: '1 + 2' })).toBe(3);
    expect(
      executeHyperValue(context, {
        type: 'function',
        value: {
          params: [{ name: 'text', value: 'state.button.text' }],
          body: 'return text + "!";',
        },
      }),
    ).toBe('完成!');
    await expect(
      logicNodes.setElementProps!({
        ...context,
        data: {
          setters: [
            {
              elementId: 'button',
              propName: 'text',
              value: { type: 'string', value: 'must not apply' },
            },
            {
              elementId: 'button',
              propName: 'disabled',
              value: { type: 'expression', value: '(' },
            },
          ],
        },
      }),
    ).rejects.toThrow();
    expect(engine.elements.button?.props.text).toBe('完成');
    const report = vi.fn();
    const guarded = createLogicNodes(report);
    const invocation = { engine, lastReturnedVal: {} };
    await guarded.customJS!({
      ...invocation,
      data: {
        value: {
          type: 'function',
          value: { params: [], body: 'throw new Error("script failed");' },
        },
      },
    });
    await guarded.setElementProps!({
      ...invocation,
      data: {
        setters: [
          {
            elementId: 'button',
            propName: 'text',
            value: { type: 'string', value: 'must be skipped' },
          },
        ],
      },
    });
    expect(report).toHaveBeenCalledOnce();
    expect(engine.elements.button?.props.text).toBe('完成');
    await guarded.setElementProps!({
      ...invocation,
      lastReturnedVal: {},
      data: {
        setters: [
          {
            elementId: 'button',
            propName: 'text',
            value: { type: 'string', value: 'retry succeeded' },
          },
        ],
      },
    });
    expect(engine.elements.button?.props.text).toBe('retry succeeded');
    await logicNodes.visibleElement!({
      ...context,
      data: { elementIds: ['button'], value: { type: 'boolean', value: false } },
    });
    expect(engine.elements.button?.hidden).toBe(true);
  });

  it('executes function values and keeps requests free of implicit host credentials', async () => {
    const engine = createEngine(schema);
    const request = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ value: 1 }), { status: 200 }));
    vi.stubGlobal('fetch', request);
    const defaults = getFlowNodeManifest('interfaceRequest')!.defaultProps;
    expect(() =>
      logicNodes.interfaceRequest!({
        engine,
        data: {
          ...defaults,
          url: { type: 'string', value: 'https://example.test' },
          apiContract: { name: '记录', response: 'array', required: [], mockJson: '[]' },
        },
      }),
    ).toThrow('Invalid flow node properties');
    expect(request).not.toHaveBeenCalled();
    const result = await logicNodes.interfaceRequest!({
      engine,
      data: {
        ...getFlowNodeManifest('interfaceRequest')!.defaultProps,
        url: { type: 'expression', value: '"https://example.test/data"' },
        method: 'post',
        headers: { type: 'function', value: { params: [], body: 'return { "x-page": "hyper" };' } },
        queryParams: { type: 'function', value: { params: [], body: 'return { page: 2 };' } },
        bodyParams: {
          type: 'function',
          value: { params: [], body: 'return Promise.resolve({ test: true });' },
        },
      },
    });
    expect(result).toMatchObject({ ok: true, status: 200, data: { value: 1 } });
    expect(String(request.mock.calls[0]?.[0])).toBe('https://example.test/data?page=2');
    expect((request.mock.calls[0]?.[1].headers as Headers).get('x-page')).toBe('hyper');
    expect(request.mock.calls[0]?.[1]).toMatchObject({
      credentials: 'omit',
      redirect: 'error',
      body: '{"test":true}',
    });
    expect((request.mock.calls[0]?.[1].headers as Headers).has('authorization')).toBe(false);
    expect(
      await logicNodes.interfaceRequest!({
        engine,
        data: {
          ...getFlowNodeManifest('interfaceRequest')!.defaultProps,
          url: { type: 'string', value: 'javascript:alert(1)' },
        },
      }),
    ).toMatchObject({ ok: false, status: 0 });
    expect(request).toHaveBeenCalledTimes(1);
    request.mockResolvedValueOnce(new Response('internal payload', { status: 429 }));
    const observeRequest = vi.fn();
    expect(
      await logicNodes.interfaceRequest!({
        engine,
        observeRequest,
        data: {
          ...getFlowNodeManifest('interfaceRequest')!.defaultProps,
          url: { type: 'string', value: 'https://example.test/data?secret=private' },
        },
      }),
    ).toMatchObject({ ok: false, status: 429 });
    expect(observeRequest.mock.calls).toEqual([
      [
        {
          status: 'http_error',
          statusCode: 429,
          method: 'GET',
          durationMs: expect.any(Number),
        },
      ],
    ]);

    expect(
      await logicNodes.customJS!({
        engine,
        data: { value: { type: 'function', value: { params: [], body: 'return 42;' } } },
      }),
    ).toBe(42);
    expect(() =>
      executeHyperValue(
        { engine, data: {} },
        {
          type: 'function',
          value: {
            params: [
              { name: 'x', value: 'global.x' },
              { name: 'x', value: 'global.y' },
            ],
            body: 'return x;',
          },
        },
      ),
    ).toThrow('unique');
  });
});

it('isolates app data across projects and cancels page bindings and stale script writes', async () => {
  const config = defaultApplicationConfig();
  config.variables.push(
    { name: 'user', type: 'object', defaultValue: 'null' },
    { name: 'org', type: 'number', defaultValue: '0' },
  );
  const app = createOrigamixApp(config);
  const other = createOrigamixApp(config);
  await app.initialize();
  const login = createEngine(schema, app);
  const home = createEngine(schema, app);
  const write = logicNodes.customJS!({
    engine: login,
    data: {
      value: {
        type: 'function',
        value: {
          params: [],
          body: "app.store.set('user',{name:'Ada'});return ()=>app.store.reset('user')",
        },
      },
    },
  }) as () => void;
  login.dispose();
  expect(write).toThrow();
  expect(other.store.get('user')).toBeNull();
  expect(() => app.store.setMany({ org: 1, user: 42 })).toThrow();
  expect(app.store.get('org')).toBe(0);
  await logicNodes.setElementProps!({
    engine: home,
    data: {
      setters: [
        {
          elementId: 'button',
          propName: 'text',
          follow: true,
          value: { type: 'contextValue', value: 'app.user.name' },
        },
      ],
    },
  });
  expect(home.getState('button')?.text).toBe('Ada');
  await logicNodes.setGlobalVariable!({
    engine: home,
    data: {
      setters: [
        { name: 'user', scope: 'app', value: { type: 'expression', value: "({name:'Bo'})" } },
        { name: 'user', value: { type: 'string', value: 'page' } },
      ],
    },
  });
  expect(home.getState('button')?.text).toBe('Bo');
  expect(home.getGlobalVariable('user')).toBe('page');
  home.dispose();
  app.store.resetAll();
  expect(home.getState('button')?.text).toBe('Bo');
  app.dispose();
  other.dispose();
  expect(() => app.store.get('user')).toThrow();
});

it('scopes credentials to the API base, honors exclusions and ignores stale unauthorized responses', async () => {
  const config = defaultApplicationConfig();
  config.request.baseURL = '/api';
  config.request.headers = [{ name: 'X-Project', value: 'demo' }];
  config.auth.enabled = true;
  config.auth.rules = [{ path: '/public/**' }, { method: 'POST', path: '/login' }];
  const app = createOrigamixApp(config, { origin: 'https://app.test' });
  const engine = createEngine(schema, app);
  const send = vi.fn<typeof fetch>().mockImplementation(async () => new Response('{}'));
  vi.stubGlobal('fetch', send);
  app.auth.setToken('test');
  await logicNodes.interfaceRequest!({
    engine,
    data: {
      ...getFlowNodeManifest('interfaceRequest')!.defaultProps,
      url: { type: 'string', value: '/profile' },
    },
  });
  expect(send.mock.calls[0]?.[0]).toBe('https://app.test/api/profile');
  const header = (i: number) => new Headers(send.mock.calls[i]?.[1]?.headers);
  expect(header(0).get('authorization')).toBe('Bearer test');
  await app.request('/login?x=2', { method: 'POST' });
  await app.request('/public/info');
  await app.request('https://outside.test/api/profile', { credentials: 'include' });
  expect(header(1).has('authorization')).toBe(false);
  expect(header(2).has('authorization')).toBe(false);
  expect(header(3).has('authorization')).toBe(false);
  expect(header(3).has('X-Project')).toBe(false);
  expect(send.mock.calls[3]?.[1]?.credentials).toBe('omit');
  send.mockImplementation(async () => new Response(null, { status: 401 }));
  const old = app.request('/profile');
  app.auth.setToken('new');
  await old;
  expect(app.auth.isAuthenticated()).toBe(true);
  await app.request('/profile');
  expect(app.auth.isAuthenticated()).toBe(false);
  app.dispose();
  config.auth.mode = 'cookie';
  config.auth.policy = 'include';
  config.request.credentials = 'include';
  const cookie = createOrigamixApp(config, { origin: 'https://app.test' });
  cookie.auth.setAuthenticated(true);
  await cookie.request('/profile');
  expect(send.mock.calls.at(-1)?.[1]?.credentials).toBe('include');
  expect(cookie.auth.isAuthenticated()).toBe(true);
  await cookie.request('/public/me');
  expect(cookie.auth.isAuthenticated()).toBe(false);
  cookie.dispose();
});

it('binds project inputs, applies service policy and isolates login, refresh and logout by app', async () => {
  const config = defaultApplicationConfig();
  Object.assign(config.auth, {
    enabled: true,
    loginApiId: 'login',
    refreshApiId: 'refresh',
    logoutApiId: 'logout',
    userApiId: 'me',
  });
  const common = {
    contractDigest: '0'.repeat(64),
    parameters: [],
    bodies: [],
    responses: [{ status: '200', mediaType: 'application/json', decoder: 'json' as const }],
  };
  const api: import('@origamix/shared').ApiExecutionManifest = {
    version: 1,
    projectId: 'project_demo',
    revision: 1,
    snapshotId: 'snapshot',
    services: [
      {
        serviceId: 'users',
        auth: 'inherit',
        responsePolicy: { dataPath: '/data' },
        endpoints: [{ environmentId: 'test', baseUrl: '/users' }],
      },
      {
        serviceId: 'patients',
        auth: 'inherit',
        responsePolicy: {
          success: { path: '/code', values: [0] },
          dataPath: '/data',
          messagePath: '/message',
        },
        endpoints: [{ environmentId: 'test', baseUrl: 'https://clinic.test/api' }],
      },
      {
        serviceId: 'public',
        auth: 'none',
        responsePolicy: {},
        endpoints: [{ environmentId: 'test', baseUrl: '/public' }],
      },
    ],
    operations: [
      ...['login', 'refresh', 'logout', 'me'].map((apiId) => ({
        ...common,
        apiId,
        method: 'POST',
        serviceId: 'users',
        path: '/' + apiId,
      })),
      {
        ...common,
        apiId: 'edit',
        method: 'PUT',
        path: '/patients/{id}',
        serviceId: 'patients',
        parameters: [
          { in: 'path', name: 'id', required: true, type: 'string' },
          { in: 'header', name: 'X-Trace', required: false, type: 'string' },
          { in: 'query', name: 'page', required: false, type: 'integer' },
        ],
        bodies: [{ required: true, mediaType: 'application/json', encoding: 'json' }],
      },
      { ...common, apiId: 'public', method: 'GET', path: '/test', serviceId: 'public' },
    ],
  };
  const send = vi.fn<typeof fetch>().mockImplementation(async (url) => {
    if (String(url).endsWith('/login')) return Response.json({ data: { token: 'first' } });
    if (String(url).endsWith('/refresh')) return Response.json({ data: { token: 'second' } });
    return Response.json({ code: 0, data: { total: 2 } });
  });
  vi.stubGlobal('fetch', send);
  const options = { api, environmentId: 'test', origin: 'https://demo.test' };
  const app = createOrigamixApp(config, options);
  const engine = createEngine(schema, app);
  const run = (data: Record<string, unknown>) =>
    logicNodes.interfaceRequest!({ engine, data, event: { payload: { id: 'p 2', name: '样例' } } });
  await run({ apiId: 'login' });
  expect(app.auth.isAuthenticated()).toBe(true);
  await run({ apiId: 'refresh' });
  const authAt = (index: number) =>
    new Headers(send.mock.calls[index]![1]?.headers).get('authorization');
  expect(authAt(1)).toBe('Bearer first');
  const edit = {
    apiId: 'edit',
    pathParams: { id: { type: 'contextValue', value: 'event.payload.id' } },
    queryParams: { page: { type: 'number', value: 2 } },
    headers: { 'X-Trace': { type: 'string', value: 'ok' } },
    bodyFields: { name: { type: 'contextValue', value: 'event.payload.name' } },
  };
  expect(await run(edit)).toMatchObject({ ok: true, data: { total: 2 } });
  expect(send.mock.calls[2]![0]).toBe('https://clinic.test/api/patients/p%202?page=2');
  expect(send.mock.calls[2]![1]?.body).toBe(JSON.stringify({ name: '样例' }));
  expect(authAt(2)).toBe('Bearer second');
  expect(new Headers(send.mock.calls[2]![1]?.headers).get('x-trace')).toBe('ok');
  await run({ apiId: 'public' });
  expect(authAt(3)).toBeNull();
  send.mockResolvedValueOnce(Response.json({ code: 1, message: '拒绝' }));
  expect(await run(edit)).toMatchObject({ ok: false, status: 200, error: '拒绝' });
  expect(await run({ apiId: 'edit' })).toMatchObject({ ok: false, status: 0 });
  expect(send).toHaveBeenCalledTimes(5);
  const preview = createOrigamixApp(config, {
    ...options,
    preview: { workbenchOrigin: options.origin, simulateLogin: false },
  });
  expect(await preview.apiRequest('me')).toMatchObject({
    kind: 'configuration',
    error: expect.stringContaining('独立'),
  });
  expect(preview.auth.isAuthenticated()).toBe(false);
  send.mockResolvedValueOnce(new Response(null, { status: 204 }));
  expect(await run({ apiId: 'logout' })).toMatchObject({ ok: true, status: 204, data: null });
  expect(app.auth.isAuthenticated()).toBe(false);
  let resolveLate!: (response: Response) => void;
  const late = new Promise<Response>((resolve) => {
    resolveLate = resolve;
  });
  const isolated = createOrigamixApp(config, { ...options, transport: () => late });
  const pending = isolated.apiRequest('login');
  isolated.dispose();
  expect(await pending).toMatchObject({ kind: 'cancelled', status: 0 });
  resolveLate(Response.json({ data: { token: 'late' } }));
  expect(isolated.auth.isAuthenticated()).toBe(false);
  send.mockResolvedValueOnce(
    new Response('{', { headers: { 'content-type': 'application/json' } }),
  );
  expect(await run(edit)).toMatchObject({ kind: 'decode', status: 200 });
  engine.dispose();
  app.dispose();
  preview.dispose();
});
