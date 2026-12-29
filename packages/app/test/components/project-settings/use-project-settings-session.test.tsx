// @vitest-environment happy-dom
import { layoutPreview, applicationStartPage } from '@/features/project-settings/preview-pages';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PROJECT_SETTINGS_AGENT_ACTIVE, type ProjectSettings } from '@origamix/shared';
const mocks = vi.hoisted(() => ({ settings: vi.fn(), updateSettings: vi.fn() }));
vi.mock('@/services/projects', () => ({
  createProjectsService: () => ({ projectsService: mocks }),
}));
import { ApiRequestError } from '@/services/request';
import { defaultAppServices } from '@/services/backend';
import { useProjectSettingsSession } from '@/features/project-settings/use-project-session';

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

it('reviews Agent changes against fresh settings and preserves a competing manual draft', async () => {
  mocks.settings.mockResolvedValue(settings);
  const hook = renderHook(() => useProjectSettingsSession(settings.projectId));
  await act(async () => undefined);
  const latest = {
    ...settings,
    manifestHash: 'b'.repeat(64),
    pages: [{ pageId: 'page_new', name: 'New', slug: 'new' }],
  };
  mocks.settings.mockResolvedValue(latest);
  const proposal = {
    projectId: settings.projectId,
    manifestHash: settings.manifestHash,
    patch: { loginPageId: 'page_new' },
  };
  await act(async () => {
    await expect(hook.result.current.adoptProposal(proposal)).rejects.toThrow('重新生成');
  });
  expect(hook.result.current.dirty).toBe(false);
  proposal.manifestHash = latest.manifestHash;
  await act(async () => {
    await hook.result.current.adoptProposal(proposal);
  });
  expect(hook.result.current.draft?.shell.loginPageId).toBe('page_new');
  expect(mocks.updateSettings).not.toHaveBeenCalled();
  await expect(hook.result.current.adoptProposal(proposal)).rejects.toThrow('草稿');
  mocks.updateSettings.mockResolvedValueOnce(hook.result.current.draft);
  await act(async () => hook.result.current.save());
  expect(mocks.updateSettings).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ expectedHash: latest.manifestHash }),
  );
});

it('refreshes page choices while preserving the unsaved layout settings', async () => {
  mocks.settings.mockResolvedValue(settings);
  const hook = renderHook(() => useProjectSettingsSession(settings.projectId));
  await act(async () => undefined);
  act(() => {
    hook.result.current.setDraft({ ...settings, shell: { ...settings.shell, title: '本地标题' } });
  });
  const latest = {
    ...settings,
    manifestHash: 'b'.repeat(64),
    pages: [{ pageId: 'page_new', name: 'New', slug: 'new' }],
  };
  mocks.settings.mockResolvedValue(latest);
  await act(async () => defaultAppServices.backend.notifyProjectPagesChanged(settings.projectId));

  expect(hook.result.current.baseline?.manifestHash).toBe(latest.manifestHash);
  expect(hook.result.current.draft?.pages).toEqual(latest.pages);
  expect(hook.result.current.draft?.shell.title).toBe('本地标题');
  expect(hook.result.current.dirty).toBe(true);
  expect(mocks.updateSettings).not.toHaveBeenCalled();
});

it('uses examples only for layout editing and opens a real application page', () => {
  const pages = [
    { pageId: 'page_home', name: '首页', slug: 'home' },
    { pageId: 'page_orders', name: '订单', slug: 'orders' },
  ];
  const project = {
    ...settings,
    pages,
    shell: { ...settings.shell, homePageId: 'page_home', standalonePageIds: ['page_home'] },
  };
  expect(layoutPreview(project, '').selectedPage?.pageId).toBe('page_orders');
  expect(layoutPreview(project, 'page_example_home').initialPageId).toBe('page_home');
  expect(applicationStartPage(project)).toBe('page_home');
  expect(layoutPreview(settings, 'page_example_home').initialPageId).toBeUndefined();
});
