// @vitest-environment happy-dom
import { defaultWorkbench } from '@/store/workbench';
const { pageTaskUpdates, useTaskNavigation, usePendingOperations } = defaultWorkbench;

import { act, renderHook, waitFor, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  listConversations: vi.fn(),
  listMessages: vi.fn(),
  getPageAgentActivity: vi
    .fn()
    .mockResolvedValue({ activeRun: null, committedWorkingVersion: null }),
  getAgentRun: vi.fn(),
  createAgentRun: vi.fn(),
  cancelAgentRun: vi.fn(),
  subscribeAgentEvents: vi.fn(),
  workingState: vi.fn(),
}));
vi.mock('@/services/agent', () => ({ createAgentService: () => mocks }));
vi.mock('@/services/schema', () => ({
  createSchemaService: () => ({
    schemaService: { workingState: mocks.workingState },
  }),
}));
import { useAgentChat } from '@/features/page-agent/use-agent-chat';

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

describe('Agent recovery', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getPageAgentActivity.mockResolvedValue({
      activeRun: null,
      committedWorkingVersion: null,
    });
    usePendingOperations.setState({ applies: {}, agents: {}, agentPreparations: {} });
    mocks.listConversations.mockResolvedValue({ conversations: [] });
    mocks.listMessages.mockResolvedValue({ messages: [] });
    mocks.workingState.mockResolvedValue({ revisionId: 'revision_1', workingVersion: 1 });
    mocks.getAgentRun.mockResolvedValue({ run: { runId: 'run_1', status: 'completed' } });
    mocks.subscribeAgentEvents.mockReturnValue(() => undefined);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it.each([true, false])(
    'attributes only the committed Working snapshot to an Agent Run (matching hash: %s)',
    async (matches) => {
      const run = {
        projectId: 'project_1',
        pageId: 'page_a',
        conversationId: 'conversation_1',
        runId: 'run_1',
        status: 'completed',
        baseWorkingVersion: 1,
        resultWorkingVersion: 2,
        resultWorkingHash: 'a'.repeat(64),
      };
      mocks.createAgentRun.mockResolvedValue({ ...run, run });
      const before = { elements: {} };
      const after = { elements: { button: { type: 'Button', props: {} } } };
      mocks.workingState
        .mockResolvedValueOnce({ workingVersion: 1, schema: before })
        .mockResolvedValue({
          workingVersion: 2,
          workingHash: (matches ? 'a' : 'b').repeat(64),
          schema: after,
        });
      const hook = renderHook(() => useAgentChat('project_1', 'page_a'));
      await waitFor(() => expect(hook.result.current.canSend).toBe(true));
      await act(async () => hook.result.current.send('添加按钮'));
      await waitFor(() =>
        expect(hook.result.current.changes).toEqual(matches ? { before, after } : 'expired'),
      );
      act(() => {
        hook.result.current.selectConversation(null);
      });
      expect(hook.result.current.changes).toBeUndefined();
    },
  );

  it('blocks another submission during a collaborator Run without fetching private history', async () => {
    mocks.getPageAgentActivity.mockResolvedValue({
      activeRun: null,
      committedWorkingVersion: null,
      collaboratorActive: true,
      sharedWorkingVersion: 7,
    });
    const hook = renderHook(() => useAgentChat('project_1', 'page_a'));
    await waitFor(() => expect(hook.result.current.activity).toBe('running'));
    expect(hook.result.current.canSend).toBe(false);
    expect(hook.result.current.sharedWorkingVersion).toBe(7);
    expect(mocks.getAgentRun).not.toHaveBeenCalled();
    expect(mocks.subscribeAgentEvents).not.toHaveBeenCalled();
    mocks.getPageAgentActivity.mockResolvedValue({
      activeRun: null,
      committedWorkingVersion: null,
      collaboratorActive: false,
      sharedWorkingVersion: 8,
    });
    await act(async () => hook.result.current.refresh());
    await waitFor(() => expect(hook.result.current.canSend).toBe(true));
    expect(hook.result.current.sharedWorkingVersion).toBe(8);
  });

  it('blocks submissions until recovery succeeds, including after a failed recovery', async () => {
    mocks.listConversations.mockRejectedValueOnce(new Error('offline'));
    const hook = renderHook(() => useAgentChat('project_1', 'page_a'));
    expect(hook.result.current.activity).toBe('unknown');
    await waitFor(() => expect(hook.result.current.state.error).toBe('offline'));
    await act(async () => {
      await expect(hook.result.current.send('hello')).rejects.toThrow();
    });
    expect(mocks.createAgentRun).not.toHaveBeenCalled();
    await act(async () => hook.result.current.retry());
    expect(hook.result.current.activity).toBe('idle');
  });

  it('retries an interrupted Run from the saved conversation after reopening', async () => {
    mocks.listConversations.mockResolvedValue({
      conversations: [{ conversationId: 'conversation_1' }],
    });
    mocks.listMessages.mockResolvedValue({
      messages: [
        {
          messageId: 'message_user',
          runId: 'run_interrupted',
          sequence: 1,
          role: 'user',
          content: { version: '1', blocks: [{ type: 'text', text: '添加表单' }] },
        },
      ],
    });
    mocks.getAgentRun.mockResolvedValue({
      run: { runId: 'run_interrupted', status: 'interrupted' },
    });
    mocks.createAgentRun.mockResolvedValue({
      conversationId: 'conversation_1',
      runId: 'run_retry',
      status: 'completed',
      run: { runId: 'run_retry', status: 'completed' },
    });

    const hook = renderHook(() => useAgentChat('project_1', 'page_a'));
    await waitFor(() => expect(hook.result.current.hasRetryableRun).toBe(true));
    await act(async () => hook.result.current.retry());

    expect(mocks.createAgentRun).toHaveBeenCalledOnce();
    expect(mocks.createAgentRun).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: 'conversation_1',
        retryOfRunId: 'run_interrupted',
        baseWorkingVersion: 1,
        content: { version: '1', blocks: [{ type: 'text', text: '添加表单' }] },
      }),
    );
  });

  it('keeps unrelated drafts selected and refreshes a linked task even when the retry finishes between activity polls', async () => {
    mocks.listConversations.mockResolvedValue({
      conversations: [{ conversationId: 'conversation_1' }],
    });
    let latest = 'run_old';
    mocks.listMessages.mockImplementation(async (_project, _page, id) => ({
      messages:
        id === 'conversation_1'
          ? []
          : [
              {
                conversationId: id,
                runId: latest,
                messageId: latest,
                role: 'user',
                sequence: latest === 'run_old' ? 1 : 2,
                content: { version: '1', blocks: [{ type: 'text', text: '编辑页面' }] },
              },
            ],
    }));
    mocks.getAgentRun.mockImplementation(async (_project, runId) => ({
      run: {
        runId,
        status: runId === 'run_old' ? 'failed' : 'completed',
        requestId: 'project_' + 'a'.repeat(32) + '_0',
        projectTask:
          runId === 'run_old'
            ? {
                runId: 'task',
                pageRunId: runId,
                conversationId: 'conversation_2',
                status: 'retryable',
              }
            : undefined,
      },
    }));
    const hook = renderHook(() => useAgentChat('project_1', 'page_a'));
    await waitFor(() => expect(hook.result.current.canSend).toBe(true));
    const target = { projectId: 'project_1', pageId: 'page_a', conversationId: 'conversation_2' };
    act(() => pageTaskUpdates.setState({ update: { ...target, runId: latest } }));
    expect(hook.result.current.conversationId).toBe('conversation_1');
    expect(hook.result.current.updatedConversationId).toBe('conversation_2');
    act(() => useTaskNavigation.setState({ target }));
    await waitFor(() => expect(hook.result.current.hasRetryableRun).toBe(true));
    latest = 'run_retry';
    act(() => pageTaskUpdates.setState({ update: { ...target, runId: latest } }));
    await waitFor(() => expect(hook.result.current.state.run?.runId).toBe(latest));
    expect(hook.result.current.hasRetryableRun).toBe(false);
    expect(hook.result.current.conversationId).toBe('conversation_2');
    expect(mocks.createAgentRun).not.toHaveBeenCalled();
  });

  it('refreshes an unconfirmed Working commit without sending a new Run', async () => {
    mocks.listConversations.mockResolvedValue({
      conversations: [{ conversationId: 'conversation_1' }],
    });
    mocks.listMessages.mockResolvedValue({
      messages: [
        {
          messageId: 'message_user',
          runId: 'run_unconfirmed',
          sequence: 1,
          role: 'user',
          content: { version: '1', blocks: [{ type: 'text', text: '添加表单' }] },
        },
      ],
    });
    mocks.getAgentRun.mockResolvedValue({
      run: { runId: 'run_unconfirmed', status: 'failed', errorCode: 'WORKING_COMMIT_UNCONFIRMED' },
    });

    const hook = renderHook(() => useAgentChat('project_1', 'page_a'));
    await waitFor(() => expect(hook.result.current.state.run?.runId).toBe('run_unconfirmed'));
    expect(hook.result.current.hasRetryableRun).toBe(false);
    await act(async () => hook.result.current.retry());
    expect(mocks.createAgentRun).not.toHaveBeenCalled();
  });

  it('recovers Agent admission after rejecting stale preview evidence', async () => {
    const hook = renderHook(() => useAgentChat('project_1', 'page_a'));
    await waitFor(() => expect(hook.result.current.activity).toBe('idle'));
    mocks.workingState.mockResolvedValue({ workingVersion: 2, workingHash: 'b'.repeat(64) });
    await act(async () => {
      await expect(
        hook.result.current.repair(
          {
            type: 'runtime_repair',
            snapshotId: 'preview_1',
            runtimeSessionId: 'runtime_1',
            executionId: 1,
            workingHash: 'a'.repeat(64),
            elementId: 'button_submit',
            flowId: 'submit',
            nodeId: 'request',
            visited: ['start'],
            durationMs: 4,
            failure: { code: 'NETWORK_ERROR' },
          },
          1,
        ),
      ).rejects.toThrow('预览已过期');
    });
    await waitFor(() => expect(hook.result.current.activity).toBe('idle'));
    expect(mocks.createAgentRun).not.toHaveBeenCalled();
    expect(usePendingOperations.getState().agentPreparations).toEqual({});
  });

  it('reconciles a fast Run without losing its terminal response or Working version', async () => {
    let onEvent: ((event: unknown) => void) | undefined;
    mocks.subscribeAgentEvents.mockImplementation(
      (_projectId: string, _runId: string, listener: { onEvent: (event: unknown) => void }) => {
        onEvent = listener.onEvent;
        return () => undefined;
      },
    );
    const userMessage = {
      messageId: 'message_user',
      runId: 'run_fast',
      sequence: 1,
      role: 'user',
      content: { version: '1', blocks: [{ type: 'text', text: '添加表单' }] },
    };
    const assistantMessage = {
      messageId: 'message_assistant',
      runId: 'run_fast',
      sequence: 2,
      role: 'assistant',
      content: { version: '1', blocks: [{ type: 'text', text: '已添加表单。' }] },
    };
    mocks.listConversations
      .mockResolvedValueOnce({ conversations: [] })
      .mockResolvedValue({ conversations: [{ conversationId: 'conversation_1' }] });
    mocks.createAgentRun.mockResolvedValue({
      conversationId: 'conversation_1',
      runId: 'run_fast',
      status: 'queued',
      run: {
        runId: 'run_fast',
        pageId: 'page_a',
        status: 'queued',
      },
    });
    mocks.getAgentRun.mockResolvedValue({
      run: {
        runId: 'run_fast',
        pageId: 'page_a',
        status: 'completed',
        resultWorkingVersion: 2,
      },
    });
    mocks.listMessages
      .mockResolvedValueOnce({ messages: [userMessage, assistantMessage] })
      .mockResolvedValueOnce({ messages: [userMessage] })
      .mockResolvedValue({ messages: [userMessage, assistantMessage] });
    const hook = renderHook(() => useAgentChat('project_1', 'page_a'));
    await waitFor(() => expect(hook.result.current.activity).toBe('idle'));

    let submission: Promise<void> | undefined;
    act(() => {
      submission = hook.result.current.send('添加表单');
    });
    await waitFor(() => expect(onEvent).toBeDefined());
    await act(async () => submission);
    expect(hook.result.current.state.messages).toEqual([userMessage]);
    expect(hook.result.current.state.stage).toBe('queued');
    const progress = {
      version: '1' as const,
      eventId: 1,
      sequence: 1,
      type: 'run.progress',
      runId: 'run_fast',
      projectId: 'project_1',
      pageId: 'page_a',
      requestId: 'request_1',
      occurredAt: '2026-09-24T00:00:00.000Z',
      payload: { status: 'reasoning', phase: 'reasoning', message: '正在思考并规划页面修改' },
    };
    act(() => onEvent!({ ...progress, projectId: 'project_other' }));
    expect(hook.result.current.state.stage).toBe('queued');
    act(() => onEvent!(progress));
    expect(hook.result.current.state.stage).toBe('reasoning');
    act(() => {
      onEvent!({
        version: '1',
        eventId: 2,
        sequence: 2,
        type: 'run.completed',
        runId: 'run_fast',
        projectId: 'project_1',
        pageId: 'page_a',
        requestId: 'request_1',
        occurredAt: '2026-09-24T00:00:00.000Z',
        payload: {
          status: 'completed',
          outcome: 'changed',
          response: '已添加表单。',
          resultWorkingVersion: 2,
        },
      });
    });
    expect(hook.result.current.state.committedWorkingVersion).toBe(2);
    await waitFor(() => expect(hook.result.current.activity).toBe('idle'));
    await waitFor(() =>
      expect(hook.result.current.state.messages).toEqual([userMessage, assistantMessage]),
    );
    expect(mocks.listMessages).toHaveBeenLastCalledWith('project_1', 'page_a', 'conversation_1', {
      afterSequence: 1,
    });
    expect(hook.result.current.state.streamedText).toBe('');
  });

  it('settles a completed Run after SSE closes without starting another subscription', async () => {
    let onClose: (() => void) | undefined;
    mocks.subscribeAgentEvents.mockImplementation(
      (_projectId: string, _runId: string, listener: { onClose: () => void }) => {
        onClose = listener.onClose;
        return () => undefined;
      },
    );
    const userMessage = {
      messageId: 'message_user',
      runId: 'run_1',
      sequence: 1,
      role: 'user',
      content: { version: '1', blocks: [{ type: 'text', text: '重置页面' }] },
    };
    const assistantMessage = {
      messageId: 'message_assistant',
      runId: 'run_1',
      sequence: 2,
      role: 'assistant',
      content: { version: '1', blocks: [{ type: 'text', text: '页面已重置。' }] },
    };
    mocks.listConversations.mockResolvedValue({
      conversations: [{ conversationId: 'conversation_1' }],
    });
    mocks.listMessages
      .mockResolvedValueOnce({ messages: [userMessage] })
      .mockResolvedValue({ messages: [userMessage, assistantMessage] });
    mocks.getAgentRun
      .mockResolvedValueOnce({ run: { runId: 'run_1', pageId: 'page_a', status: 'reasoning' } })
      .mockResolvedValue({
        run: { runId: 'run_1', pageId: 'page_a', status: 'completed', resultWorkingVersion: 2 },
      });
    const hook = renderHook(() => useAgentChat('project_1', 'page_a'));
    await waitFor(() => expect(onClose).toBeDefined());
    vi.useFakeTimers();
    await act(async () => {
      onClose!();
      await vi.advanceTimersByTimeAsync(750);
    });
    expect(hook.result.current.activity).toBe('idle');
    expect(hook.result.current.state.messages).toEqual([userMessage, assistantMessage]);
    expect(mocks.subscribeAgentEvents).toHaveBeenCalledTimes(1);
  });

  it('retries the exact uncertain page request after unmount without automatically resending', async () => {
    const pageId = 'page_a';
    mocks.createAgentRun.mockRejectedValueOnce(new Error('connection lost')).mockResolvedValueOnce({
      conversationId: 'conversation_1',
      runId: 'run_1',
      status: 'completed',
      run: { runId: 'run_1', pageId: 'page_a', status: 'completed' },
    });
    const first = renderHook(() => useAgentChat('project_1', pageId));
    await waitFor(() => expect(first.result.current.activity).toBe('idle'));
    act(() => first.result.current.selectConversation(null));
    await waitFor(() => expect(first.result.current.activity).toBe('idle'));
    await act(async () => {
      await expect(first.result.current.send('hello')).rejects.toThrow();
    });
    const original = mocks.createAgentRun.mock.calls[0]![0];
    expect(original).not.toHaveProperty('target');
    expect(original).not.toHaveProperty('conversationId');

    first.unmount();
    // Recovery discovers a conversation created by the ambiguous request. Retry must
    // still omit conversationId as the original request did.
    mocks.listConversations.mockResolvedValue({
      conversations: [{ conversationId: 'conversation_1' }],
    });
    mocks.workingState.mockResolvedValue({ revisionId: 'revision_2', workingVersion: 2 });
    const next = renderHook(() => useAgentChat('project_1', pageId));
    await waitFor(() => expect(mocks.listMessages).toHaveBeenCalled());
    expect(next.result.current.pendingSubmission).toBe(true);
    expect(next.result.current.activity).toBe('unknown');
    expect(mocks.createAgentRun).toHaveBeenCalledTimes(1);
    await act(async () => next.result.current.retry());
    expect(mocks.createAgentRun.mock.calls[1]![0]).toEqual(original);
    expect(usePendingOperations.getState().agents).toEqual({});
    expect(next.result.current.activity).toBe('idle');
  });

  it('keeps the selected conversation when a prior history refresh resolves late', async () => {
    const first = { conversationId: 'conversation_1', messageId: 'message_1' };
    const second = { conversationId: 'conversation_2', messageId: 'message_2' };
    const stale = deferred<{ messages: (typeof first)[] }>();
    mocks.listConversations.mockResolvedValue({ conversations: [first, second] });
    mocks.listMessages
      .mockResolvedValueOnce({ messages: [first] })
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce({ messages: [second] });

    const hook = renderHook(() => useAgentChat('project_1', 'page_a'));
    await waitFor(() => expect(hook.result.current.state.messages).toEqual([first]));

    let refresh: Promise<void>;
    act(() => {
      refresh = hook.result.current.refresh();
      hook.result.current.selectConversation(second.conversationId);
    });
    await waitFor(() => expect(hook.result.current.state.messages).toEqual([second]));

    await act(async () => {
      stale.resolve({ messages: [first] });
      await refresh;
    });
    expect(hook.result.current.conversationId).toBe(second.conversationId);
    expect(hook.result.current.state.messages).toEqual([second]);
  });

  it('keeps the page locked when another conversation has an active Run', async () => {
    mocks.listConversations.mockResolvedValue({
      conversations: [{ conversationId: 'conversation_old' }],
    });
    const hook = renderHook(() => useAgentChat('project_1', 'page_a'));
    await waitFor(() => expect(hook.result.current.canSend).toBe(true));

    mocks.getPageAgentActivity.mockResolvedValue({
      activeRun: { runId: 'run_other', conversationId: 'conversation_other' },
      committedWorkingVersion: null,
    });
    await act(async () => hook.result.current.refresh());

    expect(hook.result.current.conversationId).toBe('conversation_old');
    expect(hook.result.current.selectConversation('conversation_other')).toBe(false);
    expect(hook.result.current.selectConversation(null)).toBe(false);
    expect(hook.result.current.activity).toBe('running');
    await act(async () => {
      await expect(hook.result.current.send('编辑页面')).rejects.toThrow();
    });
    expect(mocks.createAgentRun).not.toHaveBeenCalled();

    mocks.getPageAgentActivity.mockResolvedValue({ activeRun: null, committedWorkingVersion: 2 });
    await act(async () => hook.result.current.refresh());
    expect(hook.result.current.activity).toBe('idle');
    expect(hook.result.current.committedWorkingVersion).toBe(2);
    act(() => {
      expect(hook.result.current.selectConversation('conversation_other')).toBe(true);
    });
    await waitFor(() => expect(hook.result.current.canSend).toBe(true));
  });

  it('expires a retained clarification when the confirmed Working version changes', async () => {
    mocks.listConversations.mockResolvedValue({
      conversations: [{ conversationId: 'conversation_1' }],
    });
    mocks.listMessages.mockResolvedValue({
      messages: [{ messageId: 'message_1', runId: 'run_1', sequence: 0, role: 'user' }],
    });
    mocks.getAgentRun.mockResolvedValue({
      run: {
        runId: 'run_1',
        status: 'completed',
        clarification: { clarificationId: 'clarification_1', baseWorkingVersion: 1 },
      },
    });
    const hook = renderHook(
      ({ workingVersion }) => useAgentChat('project_1', 'page_a', { workingVersion }),
      { initialProps: { workingVersion: 1 } },
    );
    await waitFor(() => expect(hook.result.current.state.run?.clarification).toBeDefined());
    expect(hook.result.current.clarificationExpired).toBe(false);

    hook.rerender({ workingVersion: 2 });

    expect(hook.result.current.clarificationExpired).toBe(true);
    expect(mocks.getAgentRun).toHaveBeenCalledTimes(1);
  });

  it('continues a prepared submission after closing its tab and blocks a reopened tab', async () => {
    const working = deferred<{ workingVersion: number }>();
    mocks.workingState.mockReturnValueOnce(working.promise);
    mocks.createAgentRun.mockResolvedValue({
      conversationId: 'conversation_1',
      runId: 'run_1',
      status: 'completed',
      run: { runId: 'run_1', pageId: 'page_a', status: 'completed' },
    });
    const first = renderHook(() => useAgentChat('project_1', 'page_a'));
    await waitFor(() => expect(first.result.current.activity).toBe('idle'));
    let submission!: Promise<void>;
    act(() => {
      submission = first.result.current.send('hello');
    });
    await waitFor(() => expect(mocks.workingState).toHaveBeenCalled());
    first.unmount();

    const reopened = renderHook(() => useAgentChat('project_1', 'page_a'));
    await waitFor(() => expect(mocks.listConversations).toHaveBeenCalledTimes(2));
    expect(reopened.result.current.activity).toBe('unknown');
    await act(async () => {
      await expect(reopened.result.current.send('again')).rejects.toThrow();
    });
    await act(async () => {
      working.resolve({ workingVersion: 1 });
      await submission;
    });
    expect(mocks.createAgentRun).toHaveBeenCalledTimes(1);
    expect(usePendingOperations.getState().agentPreparations).toEqual({});
  });

  it('treats history failure after Run acceptance as recovery rather than failed submission', async () => {
    mocks.createAgentRun.mockResolvedValue({
      conversationId: 'conversation_1',
      runId: 'run_1',
      status: 'completed',
      run: { runId: 'run_1', pageId: 'page_a', status: 'completed' },
    });
    mocks.listConversations
      .mockResolvedValueOnce({ conversations: [] })
      .mockResolvedValue({ conversations: [{ conversationId: 'conversation_1' }] });
    mocks.listMessages.mockRejectedValueOnce(new Error('history unavailable')).mockResolvedValue({
      messages: [
        {
          messageId: 'message_1',
          runId: 'run_1',
          sequence: 1,
          role: 'user',
          content: { version: '1', blocks: [{ type: 'text', text: 'hello' }] },
        },
      ],
    });
    const hook = renderHook(() => useAgentChat('project_1', 'page_a'));
    await waitFor(() => expect(hook.result.current.activity).toBe('idle'));
    await act(async () => hook.result.current.send('hello'));
    expect(mocks.createAgentRun).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(hook.result.current.activity).toBe('idle'));
    expect(hook.result.current.state.run?.runId).toBe('run_1');
    expect(hook.result.current.state.error).toBeNull();
  });

  it('ignores history from the page that was left', async () => {
    const response = deferred<{ conversations: { conversationId: string }[] }>();
    mocks.listConversations.mockReturnValueOnce(response.promise);
    const hook = renderHook(({ pageId }) => useAgentChat('project_1', pageId), {
      initialProps: { pageId: 'page_a' },
    });
    await waitFor(() => expect(mocks.listConversations).toHaveBeenCalledTimes(1));
    hook.rerender({ pageId: 'page_b' });
    await waitFor(() => expect(hook.result.current.activity).toBe('idle'));
    await act(async () => response.resolve({ conversations: [{ conversationId: 'old' }] }));
    expect(mocks.listMessages).not.toHaveBeenCalled();
    expect(hook.result.current.activity).toBe('idle');
  });
});
