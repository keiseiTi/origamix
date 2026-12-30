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
it.each(['light', 'dark'])('creates directly in %s mode', async (theme) => {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  const close = vi.fn();
  request.mockResolvedValue({ id: 'project_new', name: 'Orders' });
  render(
    <TooltipProvider>
      <CreateProjectModal isOpen onClose={close} />
    </TooltipProvider>,
  );
  await screen.findByText('新建项目');
  expect(screen.queryByText('从需求创建')).toBeNull();
  expect(screen.queryByLabelText('应用需求')).toBeNull();
  fireEvent.change(document.getElementById('projectName')!, { target: { value: 'Orders' } });
  fireEvent.change(document.getElementById('projectCode')!, { target: { value: 'orders' } });
  fireEvent.submit(document.querySelector('form')!);
  await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  expect(request.mock.calls.map(([path]) => path)).toEqual(['/projects/create']);
});
it('reviews a requirement entered in project chat', async () => {
  const projectId = 'project_new';
  defaultWorkbench.useWorkspaceStore
    .getState()
    .setProjects([{ id: projectId, name: 'Orders', path: '', pages: [] }]);
  const message = '创建一个管理订单的应用';
  defaultWorkbench.useWorkbenchStore
    .getState()
    .setConversationDraft('project:' + projectId, null, message);
  request.mockImplementation(async (path: string, body) => {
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
