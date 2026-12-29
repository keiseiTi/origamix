// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { Toaster } from '@origamix/ui';
import { toast } from '@/lib/workbench-toast';
import type { Window as HappyWindow } from 'happy-dom';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { BUILTIN_PROJECT_STACK, SCHEMA_VERSION } from '@origamix/shared';

const mocks = vi.hoisted(() => ({
  workingState: vi.fn(),
  stack: vi.fn(),
  report: vi.fn(),
}));
vi.mock('@/services/schema', () => ({ createSchemaService: () => ({ schemaService: mocks }) }));
vi.mock('@/services/projects', () => ({
  createProjectsService: () => ({ projectsService: mocks }),
}));
vi.mock('@/services/runtime', () => ({ createRuntimeService: () => ({ runtimeService: mocks }) }));
import { PagePreviewFrame } from '@/features/preview/page-preview-frame';

const deferred = <T,>() => {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
const working = (version: number) => ({
  revisionId: 'revision_saved',
  workingVersion: version,
  workingHash: String(version).repeat(64),
  schema: {
    elements: { element_root: { type: 'container', props: {} } },
    layout: { root: 'element_root', structure: { element_root: [] } },
    flows: {},
    bindElements: [],
    context: { globalVariables: [] },
    extensions: { origamix: { schemaVersion: SCHEMA_VERSION } },
  },
});
// The test drives the iframe through MessagePort. Serve its empty document locally.
beforeEach(() => {
  const { fetch } = (window as unknown as HappyWindow).happyDOM.settings;
  const previous = fetch.interceptor;
  fetch.interceptor = {
    beforeAsyncRequest: async ({ request, window: frame }) => {
      if (new URL(request.url).pathname === '/preview.html')
        return new frame.Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } });
    },
  };
  return () => {
    fetch.interceptor = previous;
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

// Server cannot prove which iframe snapshot is current or ignore an old browser response.
it('ignores late snapshots, obsolete iframe reports and old report failures after Working advances', async () => {
  const first = deferred<ReturnType<typeof working>>(),
    report = deferred<unknown>();
  mocks.workingState
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce(working(2))
    .mockResolvedValue({ ...working(3), workingHash: working(2).workingHash });
  mocks.stack.mockResolvedValue(BUILTIN_PROJECT_STACK);
  mocks.report.mockReturnValue(report.promise);
  const props = {
    projectId: 'project_test',
    pageId: 'page_test',
    pageName: 'Test',
    externalWorkingChange: 1,
    theme: 'light' as const,
  };
  const view = render(<PagePreviewFrame {...props} active />, {
    wrapper: ({ children }) => <Toaster toastManager={toast}>{children}</Toaster>,
  });
  const frame = view.getByTitle('Test 预览') as HTMLIFrameElement;
  const post = vi.fn();
  const port = { postMessage: post, close: vi.fn() } as unknown as MessagePort;
  const send = (data: Record<string, unknown>, target = frame, targetPort = port) =>
    fireEvent(
      window,
      new MessageEvent('message', {
        source: target.contentWindow,
        origin: 'null',
        ports: data.type === 'origamix.preview.ready' ? [targetPort] : [],
        data: { projectId: props.projectId, pageId: props.pageId, ...data },
      }),
    );
  await waitFor(() => expect(mocks.workingState).toHaveBeenCalledTimes(1));
  send({ type: 'origamix.preview.ready' });
  view.rerender(<PagePreviewFrame {...props} active externalWorkingChange={2} />);
  await waitFor(() => expect(post).toHaveBeenCalled());
  const current = post.mock.calls.at(-1)![0].snapshot;
  expect(current.workingVersion).toBe(2);
  await act(async () => first.resolve(working(1)));
  expect(post.mock.calls.every(([message]) => message.snapshot?.workingVersion !== 1)).toBe(true);
  const outcome = {
    snapshotId: 'old-preview',
    pageId: 'page_test',
    pageHash: current.hash,
    reportSequence: 1,
    outcome: 'success',
    diagnostics: [],
  };
  send({ type: 'origamix.preview.outcome', report: outcome });
  expect(mocks.report).not.toHaveBeenCalled();
  send({
    type: 'origamix.preview.outcome',
    report: { ...outcome, snapshotId: current.snapshotId, pageId: 'page_other' },
  });
  send({
    type: 'origamix.preview.outcome',
    report: { ...outcome, snapshotId: current.snapshotId, pageHash: 'a'.repeat(64) },
  });
  expect(mocks.report).not.toHaveBeenCalled();
  send({
    type: 'origamix.preview.outcome',
    report: { ...outcome, snapshotId: current.snapshotId },
  });
  await waitFor(() => expect(mocks.report).toHaveBeenCalledOnce());

  view.rerender(<PagePreviewFrame {...props} active={false} externalWorkingChange={2} />);
  mocks.workingState.mockResolvedValueOnce({ ...working(2), revisionId: 'revision_new' });
  view.rerender(<PagePreviewFrame {...props} active externalWorkingChange={2} />);
  await waitFor(() => expect(mocks.workingState).toHaveBeenCalledTimes(3));
  expect(view.getByTitle('Test 预览')).toBe(frame);
  expect(post).toHaveBeenCalledOnce();

  view.rerender(<PagePreviewFrame {...props} active externalWorkingChange={3} theme='dark' />);
  await waitFor(() => expect(view.getByTitle('Test 预览')).not.toBe(frame));
  const replacement = view.getByTitle('Test 预览') as HTMLIFrameElement;
  const replacementPost = vi.fn();
  const replacementPort = {
    postMessage: replacementPost,
    close: vi.fn(),
  } as unknown as MessagePort;
  send({ type: 'origamix.preview.ready' }, replacement, replacementPort);
  expect(replacementPost.mock.calls.at(-1)![0].snapshot.workingVersion).toBe(3);
  fireEvent.click(view.getByRole('button', { name: '运行诊断' }));
  const renderObservation = {
    type: 'origamix.preview.observation',
    snapshotId: replacementPost.mock.calls.at(-1)![0].snapshot.snapshotId,
    record: {
      kind: 'render',
      status: 'ready',
      durationMs: 42,
      version: 1,
      runtimeSessionId: 'test_runtime',
      sequence: 1,
    },
  };
  const observe = (target: MessagePort, data: unknown) =>
    act(() => target.onmessage?.(new MessageEvent('message', { data })));
  observe(port, renderObservation);
  observe(replacementPort, { ...renderObservation, snapshotId: current.snapshotId });
  observe(replacementPort, {
    ...renderObservation,
    record: { ...renderObservation.record, secret: 'untrusted data' },
  });
  expect(view.queryByText('42 ms')).toBeNull();
  observe(replacementPort, renderObservation);
  expect(view.getByText('42 ms')).toBeTruthy();

  // Neither a replay nor an unrelated runtime can advance this port's sequence.
  for (const override of [{ sequence: 1 }, { sequence: 2, runtimeSessionId: 'other' }]) {
    observe(replacementPort, {
      ...renderObservation,
      record: { ...renderObservation.record, ...override, durationMs: 91 },
    });
  }
  expect(view.queryByText('91 ms')).toBeNull();
  observe(replacementPort, {
    ...renderObservation,
    record: { ...renderObservation.record, sequence: 2, durationMs: 73 },
  });
  expect(view.getByText('73 ms')).toBeTruthy();

  await act(async () => report.reject(new Error('obsolete report failure')));
  expect(view.queryByText(/obsolete report failure/)).toBeNull();
  mocks.workingState.mockRejectedValueOnce(new Error('page unavailable'));
  view.rerender(<PagePreviewFrame {...props} active externalWorkingChange={4} />);
  await waitFor(() => expect(view.getByText(/page unavailable/)).toBeTruthy());
  expect(view.getByTitle('Test 预览')).toBe(replacement);
});

// File-mode iframe readiness can arrive between the completed host read and
// React's next commit. The callback must publish the authoritative ref, not an old render.
it('publishes the loaded snapshot when iframe readiness arrives before React commits the read', async () => {
  const pending = deferred<ReturnType<typeof working>>();
  mocks.workingState.mockReturnValue(pending.promise);
  mocks.stack.mockResolvedValue(BUILTIN_PROJECT_STACK);
  const view = render(
    <PagePreviewFrame
      active
      projectId='project_test'
      pageId='page_test'
      pageName='Test'
      externalWorkingChange={null}
      theme='light'
    />,
  );
  const frame = view.getByTitle('Test 预览') as HTMLIFrameElement;
  const post = vi.fn();
  const port = { postMessage: post, close: vi.fn() } as unknown as MessagePort;
  await waitFor(() => expect(mocks.workingState).toHaveBeenCalledOnce());
  await act(async () => {
    pending.resolve(working(1));
    // Settle the read/composition microtasks while keeping React's render batched.
    for (let index = 0; index < 12; index += 1) await Promise.resolve();
    fireEvent(
      window,
      new MessageEvent('message', {
        source: frame.contentWindow,
        origin: 'null',
        ports: [port],
        data: {
          type: 'origamix.preview.ready',
          projectId: 'project_test',
          pageId: 'page_test',
        },
      }),
    );
  });
  expect(post).toHaveBeenCalledOnce();
  expect(post.mock.calls[0]![0].snapshot.workingVersion).toBe(1);
});
