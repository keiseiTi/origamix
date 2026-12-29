// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MaterialCenter } from '@/features/material-center';
import { defaultAppServices } from '@/services/backend';

afterEach(() => {
  cleanup();
  document.documentElement.classList.remove('dark');
  vi.restoreAllMocks();
});

it.each(['light', 'dark'])(
  'keeps material controls scoped to the source and resets pagination in %s mode',
  async (theme) => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const api = defaultAppServices.backend.materialCenter;
    const item = {
      name: 'order',
      version: '1.0.0',
      kind: 'umd',
      title: '订单',
      description: '列表',
      source: 'module.exports = {};',
      settings: '{}',
    } as const;
    const builtin = { ...item, name: 'login', title: '登录' };
    const list = vi.spyOn(api, 'list').mockImplementation(async (filter) =>
      filter?.after
        ? { builtin: [], items: [{ ...item, name: 'detail', title: '详情' }], next: null }
        : {
            builtin: filter?.includeBuiltin ? [builtin] : [],
            items: [item],
            next: 'order@1.0.0',
          },
    );
    vi.spyOn(api, 'get').mockResolvedValue(item);
    render(<MaterialCenter />);
    await screen.findByText('登录');
    expect(screen.queryByLabelText('删除 login@1.0.0')).toBeNull();
    fireEvent.click(screen.getByText('查看版本与操作'));
    await screen.findByLabelText('删除 order@1.0.0');
    fireEvent.click(screen.getByText('下一页'));
    await screen.findByText('详情');
    expect(screen.getByText('第 2 页')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '我的物料' }));
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(
        expect.objectContaining({ after: undefined, includeBuiltin: false }),
      ),
    );
    await screen.findByText('订单');
    expect(screen.queryByText('登录')).toBeNull();
    expect(screen.getByText('第 1 页')).toBeTruthy();
    expect(screen.queryByLabelText('删除 order@1.0.0')).toBeNull();
  },
);

it('shows a fallback for a blank failure and clears it on retry', async () => {
  const api = defaultAppServices.backend.materialCenter;
  vi.spyOn(api, 'list').mockResolvedValue({
    items: [{ name: 'order', version: '1.0.0', kind: 'schema', title: '订单', description: '' }],
    builtin: [],
    next: null,
  });
  vi.spyOn(api, 'get').mockRejectedValueOnce(new Error('   ')).mockResolvedValueOnce(null);
  render(<MaterialCenter />);
  const inspect = await screen.findByText('查看版本与操作');
  fireEvent.click(inspect);
  expect((await screen.findByRole('alert')).textContent).toBe('操作失败');
  fireEvent.click(inspect);
  await screen.findByText('此版本已移除，请刷新目录');
  expect(screen.queryByText('操作失败')).toBeNull();
});
