// @vitest-environment happy-dom
import { defaultWorkbench } from '@/store/workbench';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ProjectAgentStart } from '@origamix/shared';
import { useProjectAgent } from '@/features/project-agent/use-project-agent';
import { ApiRequestError } from '@/services/request';

const { usePendingOperations } = defaultWorkbench;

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
  usePendingOperations.setState({ projectAgents: {}, projectRunActions: {} });
  sessionStorage.clear();
  request.mockReset();
});

it.each([true, false])(
  'recovers the same project request when reopening its tab (accepted: %s)',
  async (accepted) => {
    const projectId = 'project_test';
    const submissions: ProjectAgentStart[] = [];
    let disconnect!: (error: Error) => void;
    const response = new Promise<never>((_resolve, reject) => {
      disconnect = reject;
    });
    const finished = (body: ProjectAgentStart) => ({
      projectId,
      runId: body.clientRequestId,
      conversationId: body.clientRequestId,
      status: 'completed',
      message: body.message,
      steps: [],
      createdAt: '2026-12-10T00:00:00Z',
      updatedAt: '2026-12-10T00:00:01Z',
    });
    request.mockImplementation(async (path: string, body: ProjectAgentStart) => {
      const first = submissions[0];
      if (path.endsWith('/conversations/list'))
        return accepted && first
          ? [
              {
                id: first.clientRequestId,
                title: first.message,
                updatedAt: finished(first).updatedAt,
              },
            ]
          : [];
      if (path.endsWith('/conversations/get') && first) return [finished(first)];
      if (path.endsWith('/runs/get')) {
        if (accepted && first) return finished(first);
        throw new ApiRequestError('Run not found', 404, 404);
      }
      if (path.endsWith('/runs/start')) {
        submissions.push(body);
        return submissions.length === 1 ? response : finished(body);
      }
      throw new Error(path);
    });
    const first = renderHook(() => useProjectAgent(projectId, true));
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    act(() => {
      void first.result.current.submit('创建页面');
    });
    expect(submissions).toHaveLength(1);
    first.unmount();
    disconnect(new Error('连接中断'));

    const reopened = renderHook(() => useProjectAgent(projectId, true));
    await waitFor(() => expect(reopened.result.current.loading).toBe(false));
    expect(submissions).toHaveLength(1);
    if (!accepted) {
      expect(reopened.result.current.retrySubmit).toBeDefined();
      act(() => reopened.result.current.setInput('下一条新消息'));
      await act(async () => reopened.result.current.retrySubmit?.());
      expect(submissions).toEqual([submissions[0], submissions[0]]);
      await act(async () => reopened.result.current.selectConversation(null));
      expect(reopened.result.current.input).toBe('下一条新消息');
      await act(async () =>
        reopened.result.current.selectConversation(submissions[0]!.clientRequestId),
      );
    }
    expect(reopened.result.current.retrySubmit).toBeUndefined();
    expect(reopened.result.current.runs).toMatchObject([
      { runId: submissions[0]!.clientRequestId, status: 'completed' },
    ]);
  },
);

it('blocks project writes until a failed history restore has been retried', async () => {
  request.mockRejectedValueOnce(new Error('历史读取失败')).mockResolvedValue([]);
  const { result } = renderHook(() => useProjectAgent('project_test', true));
  await waitFor(() => expect(result.current.failure).toBe('历史读取失败'));
  expect(result.current.historyReady).toBe(false);
  await act(async () => result.current.submit('创建页面'));
  expect(request).toHaveBeenCalledTimes(1);

  act(() => result.current.retryLoad());
  await waitFor(() => expect(result.current.historyReady).toBe(true));
  expect(request).toHaveBeenCalledTimes(2);
});

it.each([
  { kind: 'resume', accepted: true },
  { kind: 'resume', accepted: false },
  { kind: 'decide', accepted: true },
  { kind: 'decide', accepted: false },
] as const)(
  'recovers $kind without replaying it on reopen (accepted: $accepted)',
  async ({ kind, accepted }) => {
    const projectId = 'project_test';
    const before = {
      projectId,
      runId: 'run_one',
      conversationId: 'conversation_one',
      status: kind === 'resume' ? 'awaiting_clarification' : 'awaiting_confirmation',
      message: '处理页面',
      steps: [],
      createdAt: '2026-12-10T00:00:00Z',
      updatedAt: '2026-12-10T00:00:01Z',
    };
    const after = { ...before, status: 'completed', updatedAt: '2026-12-10T00:00:02Z' };
    const mutations: unknown[] = [];
    const sequence: string[] = [];
    let current = before;
    let offline = false;
    request.mockImplementation(async (path: string, body: unknown) => {
      if (path.endsWith('/conversations/list'))
        return [{ id: before.conversationId, title: before.message, updatedAt: current.updatedAt }];
      if (path.endsWith('/conversations/get')) return [current];
      if (path.endsWith('/runs/get')) {
        sequence.push('read');
        if (offline) throw new Error('连接中断');
        return current;
      }
      if (path.endsWith('/runs/' + kind)) {
        sequence.push('write');
        mutations.push(body);
        if (mutations.length === 1) {
          if (accepted) current = after;
          offline = true;
          throw new Error('连接中断');
        }
        current = after;
        return current;
      }
      throw new Error(path);
    });

    const first = renderHook(() => useProjectAgent(projectId, true));
    await waitFor(() => expect(first.result.current.historyReady).toBe(true));
    await act(async () => {
      if (kind === 'resume') await first.result.current.resume(before.runId, { message: '原补充' });
      else await first.result.current.decide(before.runId, 'operation_one', 'approve');
    });
    expect(first.result.current.pendingAction).toBe(true);
    await act(async () => {
      if (kind === 'resume')
        await first.result.current.resume(before.runId, { message: '另一条补充' });
      else await first.result.current.decide(before.runId, 'operation_one', 'reject');
    });
    expect(mutations).toHaveLength(1);
    first.unmount();

    offline = false;
    const reopened = renderHook(() => useProjectAgent(projectId, true));
    await waitFor(() => expect(reopened.result.current.historyReady).toBe(true));
    expect(mutations).toHaveLength(1);
    if (!accepted) {
      await act(async () => reopened.result.current.retryAction?.());
      expect(mutations).toEqual([mutations[0], mutations[0]]);
      expect(sequence.slice(-2)).toEqual(['read', 'write']);
    }
    await waitFor(() => expect(reopened.result.current.pendingAction).toBe(false));
    expect(reopened.result.current.runs).toEqual([after]);
  },
);
