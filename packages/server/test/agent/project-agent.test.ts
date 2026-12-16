import {
  defaultApplicationConfig,
  previewApplicationProposal,
  initializationDocument,
  defaultProjectShell,
  type ProjectSettings,
} from '@origamix/shared';
import { expect, it, vi } from 'vitest';
import { createProjectAgent } from '@/agent/project/project-agent';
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
