// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { emptyProjectApi, type ProjectApiDocument } from '@origamix/shared';
import { ApiCenter } from '@/features/api-center';
import { defaultAppServices } from '@/services/backend';
import { createWorkbench, WorkbenchContext } from '@/store/workbench';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});
const catalog = defaultAppServices.backend.projectsService.apiCatalog;
const project = { id: 'project_api', name: '诊所', pages: [] };
const doc = {
  ...emptyProjectApi(project.id),
  services: [{ serviceId: 'clinic', name: '患者', endpoints: [] }],
  environments: [{ environmentId: 'dev', name: '开发' }],
};
const open = (edit: boolean, key: string, document: ProjectApiDocument = doc) => {
  vi.spyOn(catalog, 'load').mockResolvedValue({ document, preferenceKey: key });
  const workbench = createWorkbench({
    kind: 'cloud',
    workspaceId: 'same',
    name: '同空间',
    permissions: { create: false, project: () => ({ edit, delete: false, label: '成员' }) },
  });
  return render(
    <WorkbenchContext.Provider value={workbench}>
      <ApiCenter project={project} flushEditor={async () => {}} onClose={() => {}} />
    </WorkbenchContext.Provider>,
  );
};
it('keeps viewer choices personal across reopen without enabling mutations', async () => {
  const first = open(false, 'alice');
  const select = await screen.findByLabelText(/我的调试环境/);
  fireEvent.change(select, { target: { value: 'dev' } });
  expect(screen.queryByText('新建接口')).toBeNull();
  expect(screen.queryByText('服务与环境')).toBeNull();
  first.unmount();
  const second = open(false, 'bob');
  expect((await screen.findByLabelText<HTMLSelectElement>(/我的调试环境/)).value).toBe('');
  second.unmount();
  open(false, 'alice');
  expect((await screen.findByLabelText<HTMLSelectElement>(/我的调试环境/)).value).toBe('dev');
});
it('reviews before save and retains the editor after a concurrent update', async () => {
  const preview = vi
    .spyOn(catalog, 'review')
    .mockResolvedValue({ confirmation: 'review', impacts: [] });
  const save = vi.spyOn(catalog, 'save').mockRejectedValue(new Error('修订号已变化'));
  open(true, 'alice');
  fireEvent.click(await screen.findByText('新建接口'));
  fireEvent.change(screen.getByLabelText('接口名称'), { target: { value: '患者信息' } });
  fireEvent.change(screen.getByLabelText('路径'), { target: { value: '/patients/{id}' } });
  fireEvent.click(screen.getByText('核对变更'));
  const confirm = await screen.findByText('确认保存');
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  await screen.findByText('修订号已变化');
  expect(save).toHaveBeenCalledWith(preview.mock.calls[0]![0], 'review');
  fireEvent.click(screen.getByText('返回编辑'));
  await waitFor(() =>
    expect(screen.getByLabelText<HTMLInputElement>('接口名称').value).toBe('患者信息'),
  );
});

it('imports only selected tags and prevents submission when review is blocked', async () => {
  vi.spyOn(catalog, 'parse').mockResolvedValue({
    operations: [
      { method: 'GET', path: '/a', tags: ['患者'], name: '患者列表' },
      { method: 'POST', path: '/b', tags: ['管理'], name: '管理操作' },
    ],
    warnings: [],
    failures: [],
  });
  const review = vi.spyOn(catalog, 'review').mockResolvedValue({
    confirmation: 'review',
    impacts: [{ apiId: '', blocked: true, location: '活动任务' }],
  });
  open(true, 'alice');
  fireEvent.click(await screen.findByText('导入文档'));
  fireEvent.change(screen.getByLabelText('粘贴文档'), { target: { value: 'spec' } });
  fireEvent.click(screen.getByText('解析文本'));
  fireEvent.change(await screen.findByLabelText('筛选导入标签'), { target: { value: '患者' } });
  fireEvent.click(screen.getByText('选择本组新增与修改'));
  fireEvent.click(screen.getByText('核对 1 项变更'));
  const confirm = await screen.findByText('确认保存');
  expect(review.mock.calls[0]![0].operations).toMatchObject([
    { name: '患者列表', serviceId: 'clinic' },
  ]);
  expect((confirm as HTMLButtonElement).disabled).toBe(true);
});

it('sends only on explicit action and keeps debug inputs and responses out of preferences', async () => {
  const request = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(Response.json({ name: 'temporary-result' }));
  const settings = vi
    .spyOn(defaultAppServices.backend.projectsService, 'settings')
    .mockResolvedValue({
      projectId: project.id,
      name: project.name,
      pages: [],
      manifestHash: 'a'.repeat(64),
      layout: { enabled: true, initialVariant: 'mix' },
      routing: { mode: 'browser', basePath: '/' },
      shell: { title: '', logo: '', standalonePageIds: [] },
    });
  const frame = open(true, 'alice', {
    ...doc,
    revision: 1,
    services: [
      {
        serviceId: 'clinic',
        name: '患者',
        endpoints: [{ environmentId: 'dev', baseUrl: 'https://clinic.example.test/v1' }],
      },
    ],
    operations: [
      {
        apiId: 'detail',
        serviceId: 'clinic',
        method: 'GET',
        path: '/patients/{id}',
        name: '患者详情',
        tags: [],
      },
    ],
  });
  fireEvent.change(await screen.findByLabelText(/我的调试环境/), { target: { value: 'dev' } });
  fireEvent.click(screen.getByText('患者详情'));
  fireEvent.click(screen.getByText(/接口调试 ·/));
  fireEvent.change(screen.getByLabelText('临时调试参数'), {
    target: { value: JSON.stringify({ path: { id: 'temporary-id' } }) },
  });
  expect(request).not.toHaveBeenCalled();
  expect(settings).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('发送真实请求'));
  await screen.findByText(/temporary-result/);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(
    'https://clinic.example.test/v1/patients/temporary-id',
    expect.objectContaining({ credentials: 'omit', method: 'GET' }),
  );
  frame.unmount();
  for (let i = 0; i < localStorage.length; i++)
    expect(localStorage.getItem(localStorage.key(i)!)).not.toContain('temporary-');
});
