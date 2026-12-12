import { defaultProjectShell, type ProjectSettings } from '@origamix/shared';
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
