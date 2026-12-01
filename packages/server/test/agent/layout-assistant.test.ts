import {
  defaultProjectShell,
  type LayoutAssistantRequest,
  type ProjectSettings,
} from '@origamix/shared';
import { expect, it, vi } from 'vitest';
import { createLayoutAssistant } from '@/agent/layout-assistant';
import { DEFAULT_AGENT_RUN_BUDGET } from '@/agent/run-budget';

const settings: ProjectSettings = {
  projectId: 'project_layout_test',
  name: 'Test',
  pages: [{ pageId: 'page_home', name: '工作台', slug: 'home' }],
  shell: defaultProjectShell(),
  layout: { enabled: true, initialVariant: 'mix' },
  routing: { mode: 'browser', basePath: '/' },
  manifestHash: 'saved',
};

it('proposes changes against the latest owned page catalog without writing settings', async () => {
  const body: LayoutAssistantRequest = {
    projectId: settings.projectId,
    draft: {
      shell: { ...settings.shell, title: '未保存的标题' },
      layout: settings.layout,
      routing: settings.routing,
    },
    history: [],
    message: '把工作台设为首页',
  };
  const proposal = {
    kind: 'proposal',
    text: '将工作台设为首页',
    operations: [{ kind: 'pageSlot', slot: 'homePageId', pageId: 'page_home' }],
  };
  const run = vi.fn().mockResolvedValue({
    text: JSON.stringify(proposal),
    usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
  });
  const getSettings = vi.fn().mockResolvedValue(settings);
  const propose = createLayoutAssistant({
    getSettings,
    getModel: async () => ({ engine: { run }, modelRef: 'fake/deterministic' }),
    budget: DEFAULT_AGENT_RUN_BUDGET,
  });
  const { signal } = new AbortController();
  await expect(propose(body, signal)).resolves.toEqual(proposal);
  expect(JSON.parse(run.mock.calls[0]![0].prompt).draft.shell.title).toBe('未保存的标题');
  expect(settings.shell.homePageId).toBeUndefined();

  getSettings.mockResolvedValueOnce(settings).mockResolvedValueOnce({ ...settings, pages: [] });
  await expect(propose(body, signal)).rejects.toMatchObject({ statusCode: 422 });
  expect(body.draft.shell.homePageId).toBeUndefined();

  getSettings.mockResolvedValueOnce({
    ...settings,
    layout: { ...settings.layout, enabled: false },
  });
  await expect(propose(body, signal)).rejects.toMatchObject({ statusCode: 409 });
  expect(run).toHaveBeenCalledTimes(2);

  run.mockResolvedValue({
    text: JSON.stringify({
      ...proposal,
      operations: [
        {
          kind: 'addMenuItem',
          item: {
            id: 'home',
            title: '首页',
            hidden: false,
            pageId: 'page_home',
            icon: 'UnknownOutlined',
          },
        },
      ],
    }),
  });
  await expect(propose(body, signal)).rejects.toMatchObject({ statusCode: 422 });
  expect(body.draft.shell.navigation).toBeUndefined();

  const iconProposal = {
    ...proposal,
    operations: [
      {
        kind: 'addMenuItem',
        item: {
          id: 'home',
          title: '首页',
          hidden: false,
          pageId: 'page_home',
          icon: 'HomeOutlined',
        },
      },
      { kind: 'updateMenuItem', id: 'home', icon: 'UserOutlined' },
      { kind: 'updateMenuItem', id: 'home', icon: null },
    ],
  };
  run.mockResolvedValue({ text: JSON.stringify(iconProposal) });
  await expect(propose(body, signal)).resolves.toEqual(iconProposal);
  expect(body.draft.shell.navigation).toBeUndefined();
});
