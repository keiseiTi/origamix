// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ApplicationFlowEditor } from '@origamix/editor';
import { Toaster } from '@origamix/ui';

afterEach(cleanup);

it('edits the app event without page nodes and keeps unfinished changes local', async () => {
  const confirm = vi.fn();
  render(
    <Toaster>
      <ApplicationFlowEditor variables={[]} theme='dark' onCancel={() => {}} onConfirm={confirm} />
    </Toaster>,
  );
  const panel = await screen.findByLabelText('流程节点面板', {}, { timeout: 5000 });
  expect(panel.textContent).not.toContain('页面事件树');
  expect(panel.textContent).not.toContain('页面跳转');
  for (const name of ['接口请求', '条件判断', '设置全局变量', '自定义 JS'])
    expect(panel.textContent).toContain(name);
  fireEvent.keyDown(screen.getByText('自定义 JS'), { key: 'Enter' });
  await screen.findByText(/孤立节点/);
  expect(confirm).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText('撤销流程修改'));
  await waitFor(() => expect(screen.queryByText(/孤立节点/)).toBeNull());
  fireEvent.click(screen.getByText('完成'));
  expect(confirm).toHaveBeenCalledWith(
    expect.objectContaining({ flow: expect.objectContaining({ startId: 'start' }) }),
  );
});
