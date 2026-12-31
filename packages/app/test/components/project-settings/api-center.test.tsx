// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  defaultApplicationConfig,
  type ApiExecutionManifest,
  type ApiScenario,
} from '@origamix/shared';
import { browserApiHost, compileApiSnapshot } from '@origamix/api-core';
import { prepareRequestPlan } from '@/preview/request-plan';
import { createOrigamixApp } from '@origamix/runtime';
import { createPreviewClient, type RequestPlan } from '@/preview/request-session';
import { ScenarioEditor } from '@/features/api-library/scenario-editor';
import { defaultAppServices } from '@/services/backend';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const contractDigest = 'a'.repeat(64);
const api: ApiExecutionManifest = {
  version: 1,
  projectId: 'project_clinic',
  snapshotId: 'installed',
  revision: 1,
  services: [
    {
      serviceId: 'main',
      auth: 'inherit',
      responsePolicy: { success: { path: '/code', values: [0] }, dataPath: '/data' },
      endpoints: [{ environmentId: 'default', baseUrl: 'https://clinic.example.test' }],
    },
  ],
  operations: ['login', 'list', 'save', 'me', 'logout'].map((apiId) => ({
    apiId,
    contractDigest,
    serviceId: 'main',
    method: apiId === 'list' ? 'GET' : 'POST',
    path: '/' + apiId,
    parameters: [],
    bodies: [],
    responses: [{ status: '200', mediaType: 'application/json', decoder: 'json' }],
  })),
};
const config = defaultApplicationConfig();
Object.assign(config.auth, {
  enabled: true,
  loginApiId: 'login',
  userApiId: 'me',
  logoutApiId: 'logout',
});
const response = (data: unknown, code = 0): ApiScenario['outcome'] => ({
  kind: 'response',
  status: 200,
  mediaType: 'application/json',
  body: JSON.stringify({ code, data }),
});
const make = (
  mode: RequestPlan['mode'],
  targets: Record<string, ApiScenario['outcome'] | 'http'>,
) =>
  createPreviewClient(
    config,
    {
      api,
      environmentId: 'preview',
      requests: {
        mode,
        routes: Object.entries(targets).map(([apiId, target]) => ({
          apiId,
          contractDigest,
          target,
        })),
      },
    },
    'https://workbench.test',
  );

it('runs raw replies through authentication, business checks and faults without leaking a request', async () => {
  const http = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected HTTP'));
  const client = make('mock', {
    login: response({ token: 'synthetic-token' }),
    list: response([]),
    me: response(null, 1),
    logout: { kind: 'response', status: 401 },
  });
  expect((await client.apiRequest('login')).ok).toBe(true);
  expect(client.auth.isAuthenticated()).toBe(true);
  expect(await client.apiRequest('list')).toMatchObject({ ok: true, data: [] });
  expect(await client.apiRequest('me')).toMatchObject({ ok: false, kind: 'business', status: 200 });
  expect(await client.apiRequest('save')).toMatchObject({
    ok: false,
    status: 0,
    kind: 'configuration',
  });
  await expect(client.request('https://other.test/write', { method: 'POST' })).rejects.toThrow();
  expect(await client.apiRequest('logout')).toMatchObject({ ok: false, status: 401 });
  expect(client.auth.isAuthenticated()).toBe(false);
  client.dispose();
  for (const kind of ['network', 'timeout', 'cancelled'] as const) {
    const session = make('mock', { list: { kind } });
    expect(await session.apiRequest('list')).toMatchObject({ ok: false, status: 0, kind });
    session.dispose();
  }
  expect(() => make('mock', { list: 'http' })).toThrow();
  expect(() => make('mixed', { login: 'http' })).toThrow();
  expect(http).not.toHaveBeenCalled();
});
it('allows only selected operations, with a separate live credential store', async () => {
  const http = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(Response.json({ code: 0, data: [] }));
  const client = make('mixed', { login: response({ token: 'synthetic-token' }), list: 'http' });
  await client.apiRequest('login');
  await client.apiRequest('save');
  await client.apiRequest('list');
  await expect(client.request('https://other.test/')).rejects.toThrow();
  expect(http).toHaveBeenCalledTimes(1);
  expect(http).toHaveBeenCalledWith(
    'https://clinic.example.test/list',
    expect.objectContaining({ credentials: 'omit' }),
  );
  expect(new Headers(http.mock.calls[0]![1]?.headers).has('authorization')).toBe(false);
  client.dispose();
});

it('generates a local response without a source and rejects a changed endpoint before real traffic', async () => {
  const { manifest, snapshot } = await compileApiSnapshot(
    {
      version: 1,
      projectId: api.projectId,
      revision: 1,
      snapshotId: 'clinic',
      services: [
        {
          ...api.services[0]!,
          name: '测试服务',
          operations: [
            { apiId: 'list', operationKey: 'list', revision: 1, pointer: '/paths/~1list/get' },
          ],
          models: [],
          document: {
            openapi: '3.2.1',
            info: { title: 'Test', version: '1' },
            paths: {
              '/list': {
                get: {
                  responses: {
                    '200': {
                      description: '成功',
                      content: { 'application/json': { schema: { type: 'integer' } } },
                    },
                  },
                },
              },
            },
          },
        },
      ],
    },
    browserApiHost,
  );
  const library = { installed: async () => snapshot, scenario: vi.fn() };
  const plan = await prepareRequestPlan(library, {
    api: manifest,
    mode: 'mock',
    choices: {},
    selected: { list: 'model' },
  });
  expect(plan.routes[0]?.target).toMatchObject({ kind: 'response', body: '0' });
  expect(library.scenario).not.toHaveBeenCalled();
  const changed = structuredClone(snapshot);
  changed.services[0]!.endpoints[0]!.baseUrl = 'https://another.example.test';
  await expect(
    prepareRequestPlan(
      { ...library, installed: async () => changed },
      { api: manifest, mode: 'real', choices: {}, selected: {} },
    ),
  ).rejects.toThrow('快照已变化');
});

it('installs the request session before application initialization', async () => {
  const http = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected HTTP'));
  const appConfig = {
    ...config,
    onInit: {
      flow: {
        startId: 'start',
        nodes: {
          start: { id: 'start', type: 'start', prev: [], next: ['load'], props: {} },
          load: {
            id: 'load',
            type: 'interfaceRequest',
            prev: ['start'],
            next: [],
            props: { apiId: 'list' },
          },
        },
      },
    },
  };
  const app = createOrigamixApp(appConfig, { client: make('mock', { list: response([]) }) });
  await app.initialize();
  expect(app.status).toBe('ready');
  app.dispose();
  expect(http).not.toHaveBeenCalled();
});

it('generates a draft, preserves it on conflict and never sends a business request', async () => {
  const library = defaultAppServices.backend.apiLibrary;
  vi.spyOn(library, 'scenarios').mockResolvedValue([]);
  const edit = vi.spyOn(library, 'editScenario').mockRejectedValue(new Error('契约已变化'));
  const http = vi.spyOn(globalThis, 'fetch');
  const operation = {
    folder: '',
    operationKey: 'list',
    revision: 1,
    contractDigest,
    modelIds: [],
    pointer: '/paths/~1patients/get',
  };
  const document = {
    openapi: '3.2.1',
    info: { title: 'Example', version: '1' },
    paths: {
      '/patients': {
        get: {
          responses: {
            '200': {
              description: '列表',
              content: {
                'application/json': {
                  schema: { type: 'array', items: { type: 'string' } },
                  example: ['sample'],
                },
              },
            },
          },
        },
      },
    },
  };
  render(
    <ScenarioEditor
      apiProjectId='clinic'
      service={{
        folders: [],
        environments: [],
        serviceId: 'main',
        document,
        operations: [operation],
        models: [],
        name: '服务',
      }}
      operation={operation}
      title='/patients'
      close={() => {}}
    />,
  );
  fireEvent.change(await screen.findByPlaceholderText('例如 空列表'), {
    target: { value: '正常' },
  });
  fireEvent.click(screen.getByText('使用规范示例'));
  fireEvent.click(screen.getByText('保存场景'));
  await waitFor(() => expect(edit).toHaveBeenCalledTimes(1));
  expect(edit.mock.calls[0]?.[0].value?.outcome).toMatchObject({ body: '["sample"]' });
  await screen.findByText('契约已变化');
  expect(screen.getByDisplayValue('正常')).toBeTruthy();
  expect(http).not.toHaveBeenCalled();
});
