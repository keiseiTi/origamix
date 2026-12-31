// @vitest-environment happy-dom
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  defaultApplicationConfig,
  defaultProjectShell,
  type PagePreviewSnapshot,
  SCHEMA_VERSION,
  BUILTIN_PROJECT_STACK,
} from '@origamix/shared';
import { useOrigamixApp, type OrigamixApp } from '@origamix/runtime';
import { PreviewSession } from '@/preview/preview-session';
import type { ApplicationPreviewLayout } from '@/preview/application-layout';
import { useLayoutEffect } from 'react';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('never mounts a protected page before authorization, retains the app across navigation and disposes on reset', async () => {
  const application = defaultApplicationConfig();
  application.auth.enabled = true;
  application.auth.loginApiId = 'login';
  const request = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(Response.json({ data: { token: 'fixture' } }));
  const snapshot: PagePreviewSnapshot = {
    snapshotId: 'preview',
    workingVersion: 1,
    revisionId: 'revision_test',
    hash: '1'.repeat(64),
    pageId: 'page_home',
    theme: 'dark',
    stack: BUILTIN_PROJECT_STACK,
    environmentId: 'dev',
    schema: {
      elements: { root: { type: 'container', props: {} } },
      layout: { root: 'root', structure: { root: [] } },
      flows: {},
      bindElements: [],
      context: { globalVariables: [] },
      extensions: { origamix: { schemaVersion: SCHEMA_VERSION } },
    },
    api: {
      version: 1,
      projectId: 'project_demo',
      revision: 1,
      snapshotId: 'demo',
      services: [
        {
          serviceId: 'users',
          responsePolicy: {},
          auth: 'inherit',
          endpoints: [{ environmentId: 'dev', baseUrl: 'https://users.example.test' }],
        },
      ],
      operations: [
        {
          apiId: 'login',
          serviceId: 'users',
          contractDigest: 'a'.repeat(64),
          method: 'POST',
          path: '/login',
          responses: [{ status: '200', mediaType: 'application/json', decoder: 'json' }],
          parameters: [],
          bodies: [{ mediaType: 'application/json', encoding: 'json', required: true }],
        },
      ],
    },
  };
  application.variables = [{ name: 'user', type: 'object', defaultValue: 'null' }];
  const layout: ApplicationPreviewLayout = {
    application,
    title: 'Preview',
    enabled: false,
    variant: 'side',
    pages: ['page_home', 'page_login', 'page_detail'].map((pageId) => ({ pageId, name: pageId })),
    shell: { ...defaultProjectShell(), homePageId: 'page_home', loginPageId: 'page_login' },
  };
  const mounted = vi.fn();
  const navigate = vi.fn(),
    fail = vi.fn();
  const Probe = ({ id }: { id: string }) => {
    const app = useOrigamixApp();
    useLayoutEffect(() => {
      mounted(id, app);
    }, [id, app]);
    return null;
  };
  const view = (pageId: string, mode: 'real' | 'mock' = 'real') => (
    <PreviewSession
      key={mode}
      snapshot={{
        ...snapshot,
        pageId,
        requests: {
          mode,
          routes: [
            {
              apiId: 'login',
              contractDigest: 'a'.repeat(64),
              target:
                mode === 'real'
                  ? 'http'
                  : {
                      kind: 'response',
                      status: 200,
                      mediaType: 'application/json',
                      body: '{"data":{"token":"synthetic-token"}}',
                    },
            },
          ],
        },
      }}
      layout={layout}
      pageId={pageId}
      navigate={navigate}
      fail={fail}
    >
      <Probe id={pageId} />
    </PreviewSession>
  );
  const frame = render(view('page_home'));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('page_login'));
  expect(mounted).not.toHaveBeenCalled();
  frame.rerender(view('page_login'));
  const app: OrigamixApp = mounted.mock.calls[0]![1];
  expect(request).not.toHaveBeenCalled();
  await act(async () => {
    app.store.set('user', { name: 'fixture' });
    await app.apiRequest('login', { body: { user: 'alice' } });
  });
  expect(request).toHaveBeenCalledWith(
    'https://users.example.test/login',
    expect.objectContaining({ credentials: 'omit' }),
  );
  expect(navigate).toHaveBeenLastCalledWith('page_home');
  frame.rerender(view('page_home'));
  frame.rerender(view('page_detail'));
  expect(mounted).toHaveBeenLastCalledWith('page_detail', app);
  expect(app.store.get('user')).toEqual({ name: 'fixture' });
  act(() => app.auth.clear());
  expect(navigate).toHaveBeenLastCalledWith('page_login');
  frame.rerender(view('page_login', 'mock'));
  expect(app.status).toBe('disposed');
  await waitFor(() => expect(mounted.mock.calls.at(-1)?.[1]).not.toBe(app));
  const second: OrigamixApp = mounted.mock.calls.at(-1)![1];
  expect(second.auth.isAuthenticated()).toBe(false);
  await act(async () => {
    await second.apiRequest('login', { body: { user: 'alice' } });
  });
  expect(second.auth.isAuthenticated()).toBe(true);
  expect(request).toHaveBeenCalledTimes(1);
  expect(fail).not.toHaveBeenCalled();
  frame.unmount();
  expect(second.status).toBe('disposed');
});
