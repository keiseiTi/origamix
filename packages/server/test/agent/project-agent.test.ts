import {
  defaultApplicationConfig,
  previewApplicationProposal,
  initializationDocument,
  defaultProjectShell,
  type ProjectSettings,
} from '@origamix/shared';
import { expect, it, vi } from 'vitest';
import { createProjectAgent } from '@/agent/project/planning/project-agent';
import { DEFAULT_AGENT_RUN_BUDGET } from '@/agent/model/run-budget';

it('uses saved project settings and validates navigation against the current page catalog', async () => {
  const settings: ProjectSettings = {
    projectId: 'project_test',
    name: 'Test',
    pages: [{ pageId: 'page_home', name: '工作台', slug: 'home' }],
    shell: defaultProjectShell(),
    layout: { enabled: false, initialVariant: 'mix' },
    routing: { mode: 'browser', basePath: '/' },
    manifestHash: 'saved',
  };
  const answer = { text: '打开工作台', actions: [{ kind: 'page', pageId: 'page_home' }] };
  const run = vi.fn().mockResolvedValue({ text: JSON.stringify(answer) });
  const getSettings = vi.fn().mockResolvedValue(settings);
  const chat = createProjectAgent({
    getSettings,
    getModel: async () => ({ engine: { run }, modelRef: 'fake/deterministic' }),
    budget: DEFAULT_AGENT_RUN_BUDGET,
  });
  const body = { projectId: settings.projectId, message: '打开工作台', history: [] };
  const { signal } = new AbortController();

  await expect(chat(body, signal)).resolves.toEqual(answer);
  expect(JSON.parse(run.mock.calls[0]![0].prompt).layout.enabled).toBe(false);

  getSettings.mockResolvedValueOnce(settings).mockResolvedValueOnce({ ...settings, pages: [] });
  await expect(chat(body, signal)).rejects.toMatchObject({ statusCode: 422 });

  run.mockResolvedValue({ text: JSON.stringify({ ...answer, operations: [] }) });
  await expect(chat(body, signal)).rejects.toMatchObject({ statusCode: 422 });
});

it('binds reviewed application patches to the saved project and withholds configured values from model context', async () => {
  const application = defaultApplicationConfig();
  application.variables = [
    { name: 'profile', type: 'object', defaultValue: '{"name":"private-fixture"}' },
  ];
  application.request.headers = [{ name: 'X-Example', value: 'private-fixture' }];
  const settings: ProjectSettings = {
    projectId: 'project_one',
    manifestHash: 'original',
    name: 'Example',
    pages: [
      { pageId: 'page_main', slug: 'home', name: '首页' },
      { pageId: 'page_auth', slug: 'login', name: '登录' },
    ],
    shell: defaultProjectShell(),
    layout: { enabled: false, initialVariant: 'mix' },
    routing: { mode: 'browser', basePath: '/' },
    application,
  };
  const patch = {
    layoutOperations: [
      { kind: 'appearance', enabled: true, variant: 'side', title: '管理平台' },
      { kind: 'routing', routing: { mode: 'hash', basePath: '/app/' } },
      { kind: 'pageLayout', pageId: 'page_auth', enabled: false },
      {
        kind: 'addMenuItem',
        item: { id: 'main', title: '首页', pageId: 'page_main', hidden: false },
      },
    ],
    loginPageId: 'page_auth',
    homePageId: 'page_main',
    request: { timeout: 5000 },
    auth: { enabled: true, rules: [{ path: '/session' }] },
    onInit: { flow: initializationDocument().flows.onInit! },
  };
  const chat = createProjectAgent({
    getSettings: async () => settings,
    budget: DEFAULT_AGENT_RUN_BUDGET,
    getModel: async () => ({
      modelRef: 'fake/test',
      engine: {
        run: async ({ prompt, tools, signal }) => {
          expect(prompt).not.toContain('private-fixture');
          const submit = tools!.find((tool) => tool.name === 'propose_application')!;
          await expect(
            submit.execute({ ...patch, loginPageId: 'page_other' }, signal!),
          ).rejects.toThrow();
          await expect(
            submit.execute(
              {
                layoutOperations: [
                  {
                    kind: 'addMenuItem',
                    item: { id: 'bad', title: '失效', pageId: 'page_other', hidden: false },
                  },
                ],
              },
              signal!,
            ),
          ).rejects.toThrow();
          await submit.execute(patch, signal!);
          return {
            text: '{"text":"请审阅"}',
            usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
          };
        },
      },
    }),
  });
  const { proposal } = await chat(
    { projectId: settings.projectId, message: '配置认证', history: [] },
    new AbortController().signal,
  );
  expect(JSON.stringify(proposal)).not.toContain('private-fixture');
  const draft = previewApplicationProposal(settings, proposal!);
  expect(draft.layout).toEqual({ enabled: true, initialVariant: 'side' });
  expect(draft.routing).toEqual({ mode: 'hash', basePath: '/app/' });
  expect(draft.shell.navigation?.[0]?.pageId).toBe('page_main');
  expect(draft.shell.standalonePageIds).toEqual(['page_auth']);
  expect(settings.shell.navigation).toBeUndefined();
  const flow = initializationDocument().flows.onInit!;
  flow.nodes.start!.next = ['restore'];
  flow.nodes.restore = {
    id: 'restore',
    type: 'setGlobalVariable',
    prev: ['start'],
    next: [],
    props: {
      setters: [
        { scope: 'app', name: 'profile', value: { type: 'contextValue', value: 'app.profile' } },
      ],
    },
  };
  const append = { ...proposal!, patch: { appendInit: { flow } } };
  const next = previewApplicationProposal(draft, append);
  expect(next.application?.onInit?.flow.nodes.start?.next).toEqual(['restore']);
  expect(draft.application?.onInit?.flow.nodes.start?.next).toEqual([]);
  expect(() => previewApplicationProposal(next, append)).toThrow();
  expect(draft.application?.request.headers).toEqual(application.request.headers);
  expect(draft.application?.auth.enabled).toBe(true);
  expect(settings.application?.auth.enabled).toBe(false);
  expect(() =>
    previewApplicationProposal({ ...settings, manifestHash: 'changed' }, proposal!),
  ).toThrow();
  expect(() =>
    previewApplicationProposal({ ...settings, projectId: 'project_two' }, proposal!),
  ).toThrow();
});

it('adds the patient page to an existing sidebar without changing other settings', () => {
  const settings: ProjectSettings = {
    projectId: 'project_test',
    name: 'Test',
    manifestHash: 'saved',
    pages: [{ pageId: 'page_patients', slug: 'patients', name: '患者列表' }],
    shell: {
      ...defaultProjectShell(),
      navigation: [{ id: 'group', title: '管理', hidden: false }],
    },
    layout: { enabled: true, initialVariant: 'side' },
    routing: { mode: 'browser', basePath: '/' },
  };
  const ref = { projectId: settings.projectId, manifestHash: settings.manifestHash };
  const next = previewApplicationProposal(settings, {
    ...ref,
    patch: {
      layoutOperations: [
        {
          kind: 'addMenuItem',
          item: { id: 'patients', title: '患者列表', hidden: false, pageId: 'page_patients' },
        },
        { kind: 'moveMenuItem', id: 'patients', parentId: 'group' },
      ],
    },
  });
  expect(next.shell.navigation).toEqual([
    settings.shell.navigation![0],
    {
      id: 'patients',
      title: '患者列表',
      hidden: false,
      pageId: 'page_patients',
      parentId: 'group',
    },
  ]);
  expect(next.application).toBeUndefined();
  expect(settings.shell.navigation).toHaveLength(1);
  expect(() =>
    previewApplicationProposal(next, {
      ...ref,
      patch: { layoutOperations: [{ kind: 'moveMenuItem', id: 'group', parentId: 'patients' }] },
    }),
  ).toThrow(/循环/);
  const removed = previewApplicationProposal(next, {
    ...ref,
    patch: { layoutOperations: [{ kind: 'removeMenuItem', id: 'patients' }] },
  });
  expect(removed).toEqual(settings);
});
