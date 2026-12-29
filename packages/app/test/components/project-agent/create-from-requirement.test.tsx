// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  act,
  renderHook,
} from '@testing-library/react';
import { afterEach, it, expect, vi } from 'vitest';
import { TooltipProvider } from '@origamix/ui';
import { defaultWorkbench } from '@/store/workbench';
import { CreateProjectModal } from '@/features/project/dialogs/create-project-modal';
import { useProjectAgent } from '@/features/project-agent/use-project-agent';
import { ProjectAgentRunSteps } from '@/features/project-agent/project-agent-run-steps';
import type { ProjectAgentRun } from '@origamix/shared';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/services/request', async (original) => ({
  ...(await original<typeof import('@/services/request')>()),
  defaultHttpClient: {
    ...(await original<typeof import('@/services/request')>()).defaultHttpClient,
    request,
    readRequest: request,
  },
}));
afterEach(() => {
  cleanup();
  document.documentElement.classList.remove('dark');
  request.mockReset();
  sessionStorage.clear();
  defaultWorkbench.useWorkspaceStore.getState().setProjects([]);
});
it('creates once, reviews selected APIs before saving, and carries the unsent requirement to project chat', async () => {
  const projectId = 'project_new';
  const message = '创建一个管理订单的应用';
  const select = vi.fn();
  request.mockImplementation(async (path: string, body) => {
    if (path === '/projects/create') return { id: projectId, name: 'Orders' };
    if (path === '/projects/api/parse')
      return {
        operations: [{ method: 'GET', path: '/orders', tags: [], name: '查订单' }],
        warnings: [],
        failures: [],
      };
    if (path === '/projects/api/review') return { confirmation: 'confirmed', impacts: [] };
    if (path === '/projects/api/update') return { ...body.document, revision: 1 };
    if (path.endsWith('/conversations/list')) return [];
    if (path.endsWith('/runs/start'))
      return {
        projectId,
        message,
        runId: body.clientRequestId,
        conversationId: body.clientRequestId,
        status: 'completed',
        steps: [],
        createdAt: '2026-12-28T00:00:00Z',
        updatedAt: '2026-12-28T00:00:01Z',
      };
    throw Error(path);
  });
  const view = render(
    <TooltipProvider>
      <CreateProjectModal isOpen onClose={() => {}} onSelectPage={select} />
    </TooltipProvider>,
  );
  fireEvent.click(await screen.findByText('从需求创建'));
  const fill = (id: string, value: string) =>
    fireEvent.change(document.getElementById(id)!, { target: { value } });
  fill('project-requirement', message);
  fill('projectName', 'Orders');
  fill('projectCode', 'orders');
  fireEvent.submit(document.querySelector('form')!);
  fireEvent.change(await screen.findByLabelText('粘贴文档'), { target: { value: '{}' } });
  fireEvent.click(screen.getByText('解析文本'));
  fireEvent.click(await screen.findByLabelText(/查订单/));
  fireEvent.click(screen.getByText('核对 1 项变更'));
  const confirm = await screen.findByText('确认导入并进入项目');
  expect(request.mock.calls.some(([path]) => path.endsWith('/update'))).toBe(false);
  fireEvent.click(confirm);
  await waitFor(() => expect(select).toHaveBeenCalledWith('project:' + projectId));
  expect(request.mock.calls.filter(([path]) => path === '/projects/create')).toHaveLength(1);
  expect(request).toHaveBeenCalledWith(
    '/projects/api/update',
    expect.objectContaining({
      confirmation: 'confirmed',
      document: expect.objectContaining({ projectId }),
    }),
  );
  view.unmount();
  const { result } = renderHook(() => useProjectAgent(projectId, true));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.input).toBe(message);
  await act(async () => result.current.submit());
  expect(request.mock.calls.find(([path]) => path.endsWith('/runs/start'))?.[1]).toMatchObject({
    message,
    reviewPlan: true,
  });
});
it.each(['light', 'dark'])(
  'distinguishes plan approval and deletion in %s mode and only offers skip on a settled failure',
  (theme) => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const decide = vi.fn(),
      resume = vi.fn();
    const run: ProjectAgentRun = {
      projectId: 'project_a',
      conversationId: 'conv',
      runId: 'run',
      message: '任务',
      status: 'awaiting_confirmation',
      planReview: { operationId: 'operation' },
      createdAt: 'a',
      updatedAt: 'b',
      steps: [
        {
          stepId: 'make',
          kind: 'create_page',
          dependsOn: [],
          status: 'pending',
          action: { stepId: 'make', kind: 'create_page', page: { name: '首页', slug: 'home' } },
        },
      ],
    };
    const props = {
      pages: [],
      visible: true,
      disabled: false,
      onDecide: decide,
      onResume: resume,
      onOpenPage: vi.fn(),
    };
    const view = render(<ProjectAgentRunSteps {...props} run={run} />);
    expect(screen.queryByText('跳过此页并继续')).toBeNull();
    fireEvent.click(screen.getByText('确认计划并生成'));
    expect(decide).toHaveBeenCalledWith('operation', 'approve');
    view.rerender(
      <ProjectAgentRunSteps
        {...props}
        run={{ ...run, status: 'failed', steps: [{ ...run.steps[0]!, status: 'failed' }] }}
      />,
    );
    fireEvent.click(screen.getByText('跳过此页并继续'));
    expect(resume).toHaveBeenCalledWith({ skipStepId: 'make' });
  },
);
