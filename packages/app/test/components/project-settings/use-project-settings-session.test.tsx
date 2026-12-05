// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PROJECT_SETTINGS_AGENT_ACTIVE, type ProjectSettings } from '@origamix/shared';
const mocks = vi.hoisted(() => ({ settings: vi.fn(), updateSettings: vi.fn(), request: vi.fn() }));
vi.mock('@/services/projects', () => ({ projectsService: mocks }));
vi.mock('@/services/request', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/request')>()),
  request: mocks.request,
}));
import { ApiRequestError } from '@/services/request';
import { useProjectSettingsSession } from '@/components/project-settings/use-project-settings-session';

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const settings: ProjectSettings = {
  projectId: 'project_test',
  name: 'Test',
  pages: [],
  manifestHash: 'a'.repeat(64),
  layout: { enabled: true, initialVariant: 'mix' },
  routing: { mode: 'browser', basePath: '/' },
  shell: { title: '', logo: '', standalonePageIds: [] },
};

it('retains local edits after a settings conflict and explicitly saves against the reviewed manifest', async () => {
  mocks.settings.mockResolvedValue(settings);
  const hook = renderHook(() => useProjectSettingsSession(settings.projectId));
  await act(async () => undefined);
  act(() => {
    hook.result.current.setDraft({ ...settings, shell: { ...settings.shell, title: '手工修改' } });
  });
  mocks.updateSettings.mockRejectedValueOnce(
    new ApiRequestError('Agent 正在运行', PROJECT_SETTINGS_AGENT_ACTIVE, 409),
  );
  await act(async () => hook.result.current.save());
  expect(hook.result.current.stale).toBe(false);
  expect(hook.result.current.draft?.shell.title).toBe('手工修改');
  mocks.updateSettings.mockClear();
  mocks.updateSettings.mockRejectedValueOnce(new ApiRequestError('保存冲突', 409, 409));
  await act(async () => {
    await hook.result.current.save();
  });
  expect(hook.result.current.draft?.shell.title).toBe('手工修改');
  expect(hook.result.current.error).toBe('保存冲突');
  const latest = {
    ...settings,
    manifestHash: 'b'.repeat(64),
    pages: [{ pageId: 'page_new', name: 'New', slug: 'new' }],
    shell: { ...settings.shell, title: '其他修改', logo: '/logo.svg' },
  };
  mocks.settings.mockResolvedValueOnce(latest);
  await act(async () => hook.result.current.reviewLatest());
  expect(hook.result.current.conflicts).toEqual(['标题']);
  expect(hook.result.current.draft?.shell.title).toBe('手工修改');
  await act(async () => hook.result.current.save());
  expect(mocks.updateSettings).toHaveBeenCalledTimes(1);
  act(() => hook.result.current.resolveReview(true));
  expect(hook.result.current.draft).toMatchObject({
    pages: latest.pages,
    manifestHash: latest.manifestHash,
    shell: { title: '手工修改', logo: '/logo.svg' },
  });
  mocks.updateSettings.mockResolvedValueOnce(hook.result.current.draft);
  await act(async () => hook.result.current.save());
  expect(mocks.updateSettings).toHaveBeenLastCalledWith(
    expect.objectContaining({
      shell: expect.objectContaining({ title: '手工修改', logo: '/logo.svg' }),
    }),
  );
});

it('locks the layout draft during generation and commits it only on manual save', async () => {
  const proposal = {
    kind: 'proposal',
    text: '改成顶部菜单',
    operations: [{ kind: 'appearance', variant: 'top' }],
  };
  mocks.settings.mockResolvedValue(settings);
  const hook = renderHook(() => useProjectSettingsSession(settings.projectId));
  await act(async () => undefined);
  let finish: (result: typeof proposal) => void = () => undefined;
  mocks.request.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  let pending: ReturnType<typeof hook.result.current.runAssistant>;
  act(() => {
    pending = hook.result.current.runAssistant('改成顶部菜单', []);
    hook.result.current.setDraft({ ...settings, shell: { ...settings.shell, title: '不可写入' } });
    void hook.result.current.save();
  });
  expect(hook.result.current.assistantRunning).toBe(true);
  expect(hook.result.current.draft).toEqual(settings);
  expect(mocks.updateSettings).not.toHaveBeenCalled();

  act(() => hook.result.current.stopAssistant());
  act(() =>
    hook.result.current.setDraft({ ...settings, shell: { ...settings.shell, title: '手工标题' } }),
  );
  await act(async () => {
    finish(proposal);
    await pending;
  });
  expect(hook.result.current.draft?.layout.initialVariant).toBe('mix');
  expect(hook.result.current.draft?.shell.title).toBe('手工标题');

  mocks.request.mockResolvedValueOnce(proposal);
  await act(async () => {
    await hook.result.current.runAssistant('改成顶部菜单', []);
  });
  expect(hook.result.current.draft?.layout.initialVariant).toBe('top');
  expect(hook.result.current.draft?.shell.title).toBe('手工标题');
  expect(mocks.updateSettings).not.toHaveBeenCalled();

  mocks.updateSettings.mockResolvedValueOnce(hook.result.current.draft);
  await act(async () => hook.result.current.save());
  expect(mocks.updateSettings).toHaveBeenCalledOnce();
  expect(hook.result.current.dirty).toBe(false);
});
