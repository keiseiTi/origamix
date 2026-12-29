// @vitest-environment happy-dom
import { deferred } from '../../helpers/deferred';
import { ApiRequestError } from '@/services/request';
import { SCHEMA_VERSION } from '@origamix/shared';

import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { OrigamixPageSchema } from '@origamix/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const schemaMocks = vi.hoisted(() => ({
  workingState: vi.fn(),
  applyWorkingOperations: vi.fn(),
}));

vi.mock('@/services/schema', () => ({
  createSchemaService: () => ({ schemaService: schemaMocks }),
}));
import { useWorkingDraft } from '@/features/editor/use-working-draft';

type SaveResult = { schema: OrigamixPageSchema; revisionId: string; workingVersion: number };

const schema: OrigamixPageSchema = {
  elements: { element_root: { type: 'container', props: {} } },
  layout: { root: 'element_root', structure: { element_root: [] } },
  flows: {},
  bindElements: [],
  context: { globalVariables: [] },
  extensions: { origamix: { schemaVersion: SCHEMA_VERSION } },
};

describe('useWorkingDraft', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    schemaMocks.workingState.mockResolvedValue({
      schema,
      revisionId: 'revision_saved',
      workingVersion: 4,
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('replaces clean history but stops a pending debounce on a shared version conflict', async () => {
    const hook = renderHook(
      ({ version }) => useWorkingDraft('project_one', 'page_one', false, undefined, true, version),
      { initialProps: { version: 4 } },
    );
    await waitFor(() => expect(hook.result.current.initial?.workingVersion).toBe(4));
    const key = hook.result.current.snapshot?.sessionKey;
    schemaMocks.workingState.mockResolvedValue({ schema, workingVersion: 5 });
    hook.rerender({ version: 5 });
    await waitFor(() => expect(hook.result.current.initial?.workingVersion).toBe(5));
    expect(hook.result.current.snapshot?.sessionKey).not.toBe(key);
    await act(async () => new Promise((resolve) => window.setTimeout(resolve, 0)));
    vi.useFakeTimers();
    const draft = structuredClone(schema);
    draft.elements.element_root!.props = { padding: 12 };
    act(() => hook.result.current.onChange(draft));
    // A delayed notification for an older version must not interrupt a local edit.
    const editingKey = hook.result.current.snapshot?.sessionKey;
    hook.rerender({ version: 4 });
    expect(hook.result.current.conflict).toBe(false);
    expect(hook.result.current.refreshing).toBe(false);
    expect(hook.result.current.snapshot).toEqual({ schema: draft, sessionKey: editingKey });
    expect(schemaMocks.workingState).toHaveBeenCalledTimes(2);

    const latest = structuredClone(draft);
    latest.elements.element_root!.props = { padding: 16 };
    act(() => hook.result.current.onChange(latest));
    expect(hook.result.current.hasLocalEdits).toBe(true);
    expect(hook.result.current.snapshot?.schema).toEqual(latest);
    hook.rerender({ version: 6 });
    expect(hook.result.current.conflict).toBe(true);
    expect(hook.result.current.readLocalDraft()).toEqual(latest);
    await act(async () => vi.advanceTimersByTimeAsync(800));
    expect(schemaMocks.applyWorkingOperations).not.toHaveBeenCalled();
  });
  it('retains visual edits in Working without creating a Revision', async () => {
    const next = structuredClone(schema);
    next.elements.element_root!.props = { padding: 24 };
    schemaMocks.applyWorkingOperations.mockResolvedValue({
      schema: next,
      revisionId: 'revision_saved',
      workingVersion: 5,
    });
    const onWorkingCommitted = vi.fn();
    const hook = renderHook(
      ({ ready }) => useWorkingDraft('project_one', 'page_one', false, onWorkingCommitted, ready),
      { initialProps: { ready: false } },
    );
    await act(async () => Promise.resolve());
    await waitFor(() => expect(hook.result.current.initial).not.toBeNull());
    // Slow material loading must not admit engine bootstrap snapshots as edits.
    act(() => hook.result.current.onChange(next));
    await act(async () => hook.result.current.flush());
    expect(schemaMocks.applyWorkingOperations).not.toHaveBeenCalled();
    hook.rerender({ ready: true });
    await act(async () => new Promise((resolve) => window.setTimeout(resolve, 0)));

    act(() => hook.result.current.onChange(next, { immediate: true }));
    expect(hook.result.current.hasLocalEdits).toBe(true);
    const pendingUnload = new Event('beforeunload', { cancelable: true });
    expect(window.dispatchEvent(pendingUnload)).toBe(false);
    expect(onWorkingCommitted).not.toHaveBeenCalled();
    await act(async () => new Promise((resolve) => window.setTimeout(resolve, 0)));

    expect(schemaMocks.applyWorkingOperations).toHaveBeenCalledWith('project_one', 'page_one', 4, [
      { operation: 'updateElementProps', elementId: 'element_root', set: { padding: 24 } },
    ]);
    expect(hook.result.current.initial?.revisionId).toBe('revision_saved');
    expect(hook.result.current.hasLocalEdits).toBe(false);
    expect(onWorkingCommitted).toHaveBeenCalledTimes(1);
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true);
    // Hiding the canvas retains the host queue; returning must use the saved draft.
    const sessionKey = hook.result.current.snapshot?.sessionKey;
    hook.rerender({ ready: false });
    hook.rerender({ ready: true });
    expect(hook.result.current.snapshot?.schema).toEqual(next);
    expect(hook.result.current.snapshot?.sessionKey).toBe(sessionKey);
    expect(schemaMocks.workingState).toHaveBeenCalledTimes(1);
    // Explicit checkpoint creation advances Server's version without replacing history.
    act(() =>
      hook.result.current.acknowledgeWorking({
        scope: { projectId: 'project_one', pageId: 'page_one' },
        schema: next,
        workingVersion: 6,
      }),
    );
    await act(async () => new Promise((resolve) => window.setTimeout(resolve, 0)));
    const afterSave = structuredClone(next);
    afterSave.elements.element_root!.props = { padding: 40 };
    schemaMocks.applyWorkingOperations.mockResolvedValue({ schema: afterSave, workingVersion: 7 });
    act(() => hook.result.current.onChange(afterSave));
    await act(async () => hook.result.current.flush());
    expect(schemaMocks.applyWorkingOperations.mock.lastCall?.[2]).toBe(6);
    expect(hook.result.current.snapshot?.sessionKey).toBe(sessionKey);
  });

  // App owns this queue: Server cannot prove that a rejected UI flush retains
  // its local candidate or that typing avoids replaying an ambiguous write.
  it.each([false, true])(
    'recovers a lost response while retaining later edits (server committed: %s)',
    async (committed) => {
      const next = structuredClone(schema);
      next.elements.element_root!.props = { padding: 32 };
      schemaMocks.applyWorkingOperations
        .mockRejectedValueOnce(new Error('连接中断'))
        .mockResolvedValueOnce({
          schema: next,
          revisionId: 'revision_saved',
          workingVersion: committed ? 6 : 5,
        });
      const hook = renderHook(() => useWorkingDraft('project_one', 'page_one', false));
      await waitFor(() => expect(hook.result.current.initial).not.toBeNull());
      await act(async () => new Promise((resolve) => window.setTimeout(resolve, 0)));
      vi.useFakeTimers();
      const first = structuredClone(schema);
      first.elements.element_root!.props = { padding: 24 };
      act(() => hook.result.current.onChange(first));
      await act(async () => {
        await expect(hook.result.current.flush()).rejects.toThrow('连接中断');
      });
      expect(hook.result.current.error).toBe('连接中断');
      if (committed) {
        schemaMocks.workingState.mockResolvedValue({ schema: first, workingVersion: 5 });
      }
      act(() => hook.result.current.onChange(next, { immediate: true }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(schemaMocks.applyWorkingOperations).toHaveBeenCalledTimes(1);
      await act(async () => hook.result.current.flush());
      expect(schemaMocks.applyWorkingOperations).toHaveBeenLastCalledWith(
        'project_one',
        'page_one',
        committed ? 5 : 4,
        [{ operation: 'updateElementProps', elementId: 'element_root', set: { padding: 32 } }],
      );
      expect(hook.result.current.error).toBeNull();
    },
  );

  // Only the browser owns external refresh sequencing and local draft retention.
  it.each([new Error('连接中断'), new ApiRequestError('版本已变化', 409, 409)])(
    'keeps a rejected draft until reload is confirmed: %s',
    async (failure) => {
      const hook = renderHook(
        ({ refresh }) =>
          useWorkingDraft('project_one', 'page_one', false, undefined, true, refresh),
        { initialProps: { refresh: null as number | null } },
      );
      await waitFor(() => expect(hook.result.current.initial).not.toBeNull());
      const oldChange = hook.result.current.onChange;
      const updated = structuredClone(schema);
      updated.elements.element_root!.props = { padding: 16 };
      schemaMocks.workingState.mockResolvedValue({ schema: updated, workingVersion: 5 });
      hook.rerender({ refresh: 5 });
      await waitFor(() => expect(hook.result.current.initial?.workingVersion).toBe(5));
      expect(hook.result.current.initial?.schema).toEqual(updated);
      // A detached engine may finish cleanup after the new Working is installed.
      act(() => oldChange(schema));
      hook.rerender({ refresh: 5 });
      expect(hook.result.current.snapshot?.schema).toEqual(updated);
      await act(async () => new Promise((resolve) => window.setTimeout(resolve, 0)));
      const draft = structuredClone(updated);
      draft.elements.element_root!.props = { padding: 32 };
      schemaMocks.applyWorkingOperations.mockRejectedValue(failure);
      act(() => hook.result.current.onChange(draft));
      expect(hook.result.current.hasLocalEdits).toBe(true);
      expect(schemaMocks.applyWorkingOperations).not.toHaveBeenCalled();
      await act(async () => {
        await expect(hook.result.current.flush()).rejects.toThrow(failure.message);
      });
      expect(hook.result.current.conflict).toBe(failure instanceof ApiRequestError);
      hook.rerender({ refresh: 6 });
      await act(async () => Promise.resolve());
      expect(schemaMocks.workingState).toHaveBeenCalledTimes(2);
      expect(hook.result.current.snapshot?.schema).toEqual(draft);
      expect(hook.result.current.error).toBeTruthy();
      expect(schemaMocks.applyWorkingOperations).toHaveBeenCalledTimes(1);

      const confirm = vi.fn().mockReturnValue(false);
      vi.stubGlobal('confirm', confirm);
      try {
        act(() => hook.result.current.retryLoad());
        await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
        expect(hook.result.current.snapshot?.schema).toEqual(draft);
        confirm.mockReturnValue(true);
        act(() => hook.result.current.retryLoad());
        await waitFor(() => expect(hook.result.current.error).toBeNull());
        expect(hook.result.current.snapshot?.schema).toEqual(updated);
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  it('keeps edits made during a save dirty until the next write is confirmed', async () => {
    const first = structuredClone(schema);
    first.elements.element_root!.props = { padding: 12 };
    const latest = structuredClone(schema);
    latest.elements.element_root!.props = { padding: 24 };
    const firstSave = deferred<SaveResult>();
    const secondSave = deferred<SaveResult>();
    schemaMocks.applyWorkingOperations
      .mockReturnValueOnce(firstSave.promise)
      .mockReturnValueOnce(secondSave.promise);
    const hook = renderHook(() => useWorkingDraft('project_one', 'page_one', false));
    await waitFor(() => expect(hook.result.current.initial).not.toBeNull());
    await act(async () => new Promise((resolve) => window.setTimeout(resolve, 0)));
    vi.useFakeTimers();
    let pending!: Promise<void>;
    act(() => {
      hook.result.current.onChange(first);
      pending = hook.result.current.flush();
      hook.result.current.onChange(latest);
    });
    await act(async () => {
      firstSave.resolve({ schema: first, revisionId: 'revision_saved', workingVersion: 5 });
      await firstSave.promise;
    });
    expect(schemaMocks.applyWorkingOperations).toHaveBeenCalledTimes(2);
    expect(hook.result.current.snapshot?.schema).toEqual(latest);
    expect(hook.result.current.hasLocalEdits).toBe(true);
    await act(async () => {
      secondSave.resolve({ schema: latest, revisionId: 'revision_saved', workingVersion: 6 });
      await pending;
    });
    expect(hook.result.current.hasLocalEdits).toBe(false);
  });

  // The extracted view may be rebound to another page while HTTP is pending.
  // Only App can reject that old completion before updating its session projection.
  it('ignores a pending completion after the page scope changes', async () => {
    const next = structuredClone(schema);
    next.elements.element_root!.props = { padding: 24 };
    const oldSave = deferred<SaveResult>();
    schemaMocks.applyWorkingOperations
      .mockReturnValueOnce(oldSave.promise)
      .mockResolvedValueOnce({ schema: next, revisionId: 'revision_second', workingVersion: 10 });
    const onWorkingCommitted = vi.fn();
    const hook = renderHook(
      ({ pageId }) => useWorkingDraft('project_one', pageId, false, onWorkingCommitted),
      { initialProps: { pageId: 'page_one' } },
    );
    await waitFor(() => expect(hook.result.current.initial).not.toBeNull());
    await act(async () => new Promise((resolve) => window.setTimeout(resolve, 0)));
    let pending!: Promise<unknown>;
    act(() => {
      hook.result.current.onChange(next);
      pending = hook.result.current.flush().catch((reason: unknown) => reason);
    });
    schemaMocks.workingState.mockResolvedValueOnce({
      schema,
      revisionId: 'revision_second',
      workingVersion: 9,
    });
    hook.rerender({ pageId: 'page_two' });
    await waitFor(() => expect(hook.result.current.initial?.workingVersion).toBe(9));
    await act(async () => new Promise((resolve) => window.setTimeout(resolve, 0)));
    await act(async () => {
      oldSave.resolve({ schema: next, revisionId: 'revision_saved', workingVersion: 5 });
      await pending;
    });
    expect(await pending).toBeInstanceOf(Error);
    expect(onWorkingCommitted).not.toHaveBeenCalled();
    act(() => hook.result.current.onChange(next));
    await act(async () => hook.result.current.flush());
    expect(schemaMocks.applyWorkingOperations).toHaveBeenLastCalledWith(
      'project_one',
      'page_two',
      9,
      [{ operation: 'updateElementProps', elementId: 'element_root', set: { padding: 24 } }],
    );
    expect(onWorkingCommitted).toHaveBeenCalledTimes(1);
  });
});
