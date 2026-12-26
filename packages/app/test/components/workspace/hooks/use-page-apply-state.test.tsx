// @vitest-environment happy-dom
import { defaultWorkbench } from '@/store/workbench';
const { usePendingOperations } = defaultWorkbench;

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const schemaMocks = vi.hoisted(() => ({
  applyState: vi.fn(),
  workingState: vi.fn(),
  saveRevision: vi.fn(),
  restoreRevision: vi.fn(),
  apply: vi.fn(),
  reloadFromProject: vi.fn(),
}));

vi.mock('@/services/schema', () => ({
  createSchemaService: () => ({ schemaService: schemaMocks }),
}));

import { ApiRequestError } from '@/services/request';

import { usePageApplyState } from '@/features/workspace/hooks/use-page-apply-state';

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
};

const working = {
  getConfirmedWorking: vi.fn(),
  flush: vi.fn<() => Promise<void>>(),
  acknowledgeWorking: vi.fn(),
};

describe('usePageApplyState', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    working.flush.mockResolvedValue(undefined);
    usePendingOperations.setState({ applies: {}, agents: {} });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('keeps edits flushed after the restore comparison was opened', async () => {
    const committed = vi.fn();
    schemaMocks.workingState.mockResolvedValue({ workingVersion: 4 });
    const { result } = renderHook(() =>
      usePageApplyState({
        projectId: 'project_1',
        pageId: 'page_a',
        externalWorkingChange: null,
        working,
        onSchemaCommitted: committed,
      }),
    );
    await expect(result.current.restoreRevision('revision_1', 3)).rejects.toThrow();
    expect(schemaMocks.restoreRevision).not.toHaveBeenCalled();
    expect(committed).not.toHaveBeenCalled();
  });

  it('ignores an old apply-state response after the same page advances to a new Revision', async () => {
    const previous = deferred<{ status: 'external_change' }>();
    schemaMocks.applyState
      .mockReturnValueOnce(previous.promise)
      .mockResolvedValue({ status: 'saved_pending_apply' });
    const hook = renderHook(
      ({ workingVersion }) =>
        usePageApplyState({
          projectId: 'project_1',
          pageId: 'page_a',
          externalWorkingChange: workingVersion,
          working,
          onSchemaCommitted: vi.fn(),
        }),
      { initialProps: { workingVersion: 1 } },
    );

    await act(async () => vi.advanceTimersByTime(0));
    hook.rerender({ workingVersion: 2 });
    await act(async () => vi.advanceTimersByTime(0));
    await act(async () => previous.resolve({ status: 'external_change' }));

    expect(hook.result.current.applyStatus).toBe('saved_pending_apply');
  });

  it('uses a Web edit receipt and ignores an older Working read', async () => {
    const previous = deferred<{
      workingVersion: number;
      workingHash: string;
      savedSchemaHash: string;
    }>();
    schemaMocks.workingState.mockReturnValueOnce(previous.promise);
    const { result, rerender } = renderHook(
      ({ visualCommit }: { visualCommit?: { version: number; dirty: boolean } }) =>
        usePageApplyState({
          projectId: 'project_1',
          pageId: 'page_a',
          externalWorkingChange: null,
          exportsZip: true,
          visualCommit,
          working,
          onSchemaCommitted: vi.fn(),
        }),
      {
        initialProps: { visualCommit: undefined } as {
          visualCommit?: { version: number; dirty: boolean };
        },
      },
    );
    await act(async () => vi.advanceTimersByTime(0));
    await act(async () => rerender({ visualCommit: { version: 2, dirty: true } }));
    await act(async () =>
      previous.resolve({ workingVersion: 1, workingHash: 'saved', savedSchemaHash: 'saved' }),
    );
    expect(schemaMocks.workingState).toHaveBeenCalledTimes(1);
    expect(result.current.applyStatus).toBe('draft_unsaved');
  });

  it('does not publish a reload result after leaving its page', async () => {
    schemaMocks.applyState.mockResolvedValue({
      status: 'external_change',
      workingVersion: 2,
      targetSchemaHash: 'hash',
    });
    const reload = deferred<{ workingVersion: number }>();
    schemaMocks.reloadFromProject.mockReturnValue(reload.promise);
    const onSchemaCommitted = vi.fn();
    const { result, rerender } = renderHook(
      ({ pageId }) =>
        usePageApplyState({
          projectId: 'project_1',
          pageId,
          externalWorkingChange: 1,
          working,
          onSchemaCommitted,
        }),
      { initialProps: { pageId: 'page_a' } },
    );

    await act(async () => vi.advanceTimersByTime(0));
    const request = result.current.reloadFromProject();
    expect(schemaMocks.reloadFromProject).toHaveBeenCalledWith('project_1', 'page_a', {
      expectedWorkingVersion: 2,
      expectedTargetHash: 'hash',
    });
    rerender({ pageId: 'page_b' });
    await act(async () => reload.resolve({ workingVersion: 3 }));
    await request;

    expect(onSchemaCommitted).not.toHaveBeenCalled();
  });

  it('flushes and saves a Revision without replacing the editor draft or history', async () => {
    schemaMocks.applyState.mockResolvedValue({ status: 'saved_pending_apply' });
    schemaMocks.workingState.mockResolvedValue({
      revisionId: 'revision_old',
      workingVersion: 3,
    });
    schemaMocks.saveRevision.mockResolvedValue({
      revisionId: 'revision_saved',
      workingVersion: 3,
    });
    const onSchemaCommitted = vi.fn();
    const { result } = renderHook(() =>
      usePageApplyState({
        projectId: 'project_1',
        pageId: 'page_a',
        externalWorkingChange: 2,
        working,
        onSchemaCommitted,
      }),
    );

    working.getConfirmedWorking.mockReturnValue({
      scope: { projectId: 'project_1', pageId: 'page_a' },
      workingVersion: 2,
    });
    await act(async () => result.current.saveVersion());
    expect(schemaMocks.workingState).not.toHaveBeenCalled();

    expect(working.flush).toHaveBeenCalledOnce();
    expect(schemaMocks.saveRevision).toHaveBeenCalledWith('project_1', 'page_a', 2);
    expect(working.acknowledgeWorking).toHaveBeenCalledWith(
      expect.objectContaining({
        workingVersion: 3,
      }),
    );
    expect(onSchemaCommitted).not.toHaveBeenCalled();
  });
  it('sends only the displayed Revision and refreshes on a stale Apply', async () => {
    schemaMocks.applyState
      .mockResolvedValueOnce({
        status: 'saved_pending_apply',
        savedRevisionId: 'revision_1',
        workingVersion: 1,
      })
      .mockResolvedValue({
        status: 'saved_pending_apply',
        savedRevisionId: 'revision_2',
        workingVersion: 2,
      });
    schemaMocks.workingState.mockResolvedValue({ revisionId: 'revision_2', workingVersion: 2 });
    schemaMocks.apply.mockRejectedValueOnce(new ApiRequestError('Working 已变化', 409, 409));
    const { result } = renderHook(() =>
      usePageApplyState({
        projectId: 'project_1',
        pageId: 'page_a',
        externalWorkingChange: 1,
        working,
        onSchemaCommitted: vi.fn(),
      }),
    );
    await act(async () => vi.advanceTimersByTime(0));
    const flush = deferred<void>();
    working.flush.mockReturnValueOnce(flush.promise);
    await act(async () => {
      const outcome = expect(result.current.applyPage()).rejects.toThrow('Working 已变化');
      await expect(result.current.applyPage()).rejects.toThrow('仍在处理中');
      flush.resolve();
      await outcome;
    });
    expect(schemaMocks.apply).toHaveBeenCalledExactlyOnceWith(
      'project_1',
      'page_a',
      'revision_1',
      1,
      expect.any(String),
    );
    expect(schemaMocks.workingState).not.toHaveBeenCalled();
    expect(schemaMocks.applyState).toHaveBeenCalledTimes(2);
    expect(usePendingOperations.getState().applies).toEqual({});
  });

  it('keeps an ambiguous Apply across unmount, then clears it on explicit retry', async () => {
    schemaMocks.applyState.mockResolvedValue({
      status: 'saved_pending_apply',
      savedRevisionId: 'revision_1',
      workingVersion: 1,
    });
    schemaMocks.apply.mockRejectedValueOnce(new Error('connection lost')).mockResolvedValueOnce({});
    const usePage = () =>
      usePageApplyState({
        projectId: 'project_1',
        pageId: 'page_a',
        externalWorkingChange: 1,
        working,
        onSchemaCommitted: vi.fn(),
      });
    const first = renderHook(usePage);
    await act(async () => vi.advanceTimersByTime(0));
    await act(async () => {
      await expect(first.result.current.applyPage()).rejects.toThrow();
    });
    first.unmount();
    schemaMocks.workingState.mockResolvedValue({ revisionId: 'revision_2', workingVersion: 2 });
    const next = renderHook(usePage);
    await act(async () => vi.advanceTimersByTime(1500));
    expect(next.result.current.applyStatus).toBe('result_pending');
    expect(schemaMocks.apply).toHaveBeenCalledTimes(1);
    await act(async () => next.result.current.applyPage());
    expect(schemaMocks.apply.mock.calls[1]![4]).toBe(schemaMocks.apply.mock.calls[0]![4]);
    expect(schemaMocks.apply.mock.calls[1]![2]).toBe('revision_1');
    expect(schemaMocks.apply.mock.calls[1]![3]).toBe(1);
    expect(usePendingOperations.getState().applies).toEqual({});
    next.unmount();
  });
});
