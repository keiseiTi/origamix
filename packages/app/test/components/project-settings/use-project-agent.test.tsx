// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ProjectAgentStart } from '@origamix/shared';
import { useProjectAgent } from '@/components/project-settings/use-project-agent';
import { ApiRequestError } from '@/services/request';
import { usePendingOperations } from '@/store/pending-operations';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/services/request', async (original) => ({
  ...(await original<typeof import('@/services/request')>()),
  request,
}));

afterEach(() => {
  cleanup();
  usePendingOperations.setState({ projectAgents: {} });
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
      await act(async () => reopened.result.current.retrySubmit?.());
      expect(submissions).toEqual([submissions[0], submissions[0]]);
    }
    expect(reopened.result.current.retrySubmit).toBeUndefined();
    expect(reopened.result.current.runs).toMatchObject([
      { runId: submissions[0]!.clientRequestId, status: 'completed' },
    ]);
  },
);
