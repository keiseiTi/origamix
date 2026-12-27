// @vitest-environment happy-dom
import { defaultWorkbench } from '@/store/workbench';
const { usePendingOperations, useWorkbenchStore } = defaultWorkbench;

import { Toaster } from '@origamix/ui';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { SCHEMA_VERSION, type OrigamixPageSchema } from '@origamix/shared';
import type { CreateEditorOptions, EditorInstance, EditorMode } from '@origamix/editor';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from '@/lib/workbench-toast';

vi.mock('@/lib/workbench-host', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/workbench-host')>()),
  workbenchHost: () => 'desktop',
}));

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
  applyState: vi.fn(),
  workingState: vi.fn(),
  applyWorkingOperations: vi.fn(),
  saveRevision: vi.fn(),
  apply: vi.fn(),
  reloadFromProject: vi.fn(),
  listRevisions: vi.fn(),
  getRevision: vi.fn(),
  restoreRevision: vi.fn(),
  editorMounted: vi.fn(),
  flush: vi.fn<() => Promise<void> | undefined>(),
}));
// Model the public editor hooks while keeping the host persistence/recovery real.
type TestEditor = EditorInstance & { mode: EditorMode };
const EditorTestContext = createContext<TestEditor | null>(null);
vi.mock('@origamix/editor', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@origamix/editor')>()),
  useEditor: (options: CreateEditorOptions) => {
    const [mode, setMode] = useState<EditorMode>(options.initialMode ?? 'view');
    return {
      ...options,
      mode,
      setMode: async (next: EditorMode) => {
        await options.beforeViewChange?.(next);
        setMode(next);
      },
    } as TestEditor & CreateEditorOptions;
  },
  Editor: ({ editor: instance, children }: { editor: EditorInstance; children: ReactNode }) => {
    const editor = instance as TestEditor & CreateEditorOptions;
    useEffect(() => mocks.editorMounted(), []);
    return (
      <EditorTestContext.Provider value={editor}>
        <div data-testid='editor-toolbar'>{children}</div>
      </EditorTestContext.Provider>
    );
  },
  EditorView: () => {
    const editor = useContext(EditorTestContext)! as TestEditor & CreateEditorOptions;
    const { initialSchema, readOnly, readOnlyMessage, onChange } = editor;
    return (
      <>
        <output aria-label='画布 Schema'>{JSON.stringify(initialSchema)}</output>
        <button
          disabled={readOnly}
          aria-label='编辑画布'
          onClick={() => {
            onChange?.(
              {
                ...initialSchema,
                elements: {
                  ...initialSchema.elements,
                  element_root: {
                    ...initialSchema.elements.element_root!,
                    props: { ...initialSchema.elements.element_root!.props, padding: 24 },
                  },
                },
              },
              { mode: 'logic' },
            );
          }}
        >
          {readOnlyMessage ?? '画布'}
        </button>
      </>
    );
  },
  useEditorSelector: (selector: (state: object) => unknown) => {
    const editor = useContext(EditorTestContext)!;
    return selector({ mode: editor.mode, canUndo: false, canRedo: false, readOnly: false });
  },
  useEditorContext: () => useContext(EditorTestContext)!,
}));
const schema: OrigamixPageSchema = {
  elements: { element_root: { type: 'container', props: {} } },
  layout: { root: 'element_root', structure: { element_root: [] } },
  flows: {},
  bindElements: [],
  context: { globalVariables: [] },
  extensions: { origamix: { schemaVersion: SCHEMA_VERSION } },
};
vi.mock('@/materials/use-editor-materials', () => {
  const Provider = ({ children }: { children: import('react').ReactNode }) => children;
  const materials = {
    registration: { catalog: { materialSet: { id: 'antd', version: '1.0.0' } } },
    Provider,
  };
  return { useEditorMaterials: () => materials };
});
vi.mock('@/services/agent', () => ({ createAgentService: () => mocks }));
vi.mock('@/services/schema', () => ({ createSchemaService: () => ({ schemaService: mocks }) }));
vi.mock('@/features/api-center/use-project-api', () => ({ useProjectApi: () => undefined }));
vi.mock('@/features/editor/use-page-navigation-metadata', () => ({
  usePageNavigationMetadata: () => undefined,
}));
import { PageSession } from '@/features/workspace/page-session';

const editorRef = { current: null };
vi.mock('@/features/editor/use-working-draft', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/editor/use-working-draft')>();
  return {
    useWorkingDraft: (...args: Parameters<typeof actual.useWorkingDraft>) => {
      const working = actual.useWorkingDraft(...args);
      return { ...working, flush: async () => mocks.flush() ?? working.flush() };
    },
  };
});
const props = {
  pageId: 'page_a',
  editorRef,
};
describe('workspace recovery controls', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getPageAgentActivity.mockResolvedValue({
      activeRun: null,
      committedWorkingVersion: null,
    });
    usePendingOperations.setState({ applies: {}, agents: {} });
    defaultWorkbench.useWorkspaceStore.setState({
      projects: [
        {
          id: 'project_1',
          name: 'Project',
          path: '/project',
          pages: [
            { id: 'page_a', name: 'Page', fileName: 'page' },
            { id: 'page_b', name: 'Second', fileName: 'second' },
          ],
        },
      ],
    });
    useWorkbenchStore.setState({
      openPages: [
        {
          id: 'page_a',
          projectId: 'project_1',
          name: 'Page',
          fileName: 'page',
          mode: 'chat',
          status: null,
        },
        {
          id: 'page_b',
          projectId: 'project_1',
          name: 'Second',
          fileName: 'second',
          mode: 'chat',
          status: null,
        },
      ],
      conversationDrafts: { page_a: { '': 'hello' } },
    });
    mocks.applyState.mockResolvedValue({ status: 'saved_pending_apply' });
    mocks.workingState.mockResolvedValue({
      revisionId: 'revision_1',
      workingVersion: 2,
      schema,
    });
    mocks.listConversations.mockRejectedValue(new Error('无法恢复对话'));
    mocks.listRevisions.mockResolvedValue({
      revisions: [
        {
          revisionId: 'revision_1',
          parentRevisionId: null,
          source: { kind: 'user' },
          createdAt: '2026-09-17T00:00:00.000Z',
          schemaHash: 'a'.repeat(64),
          isCurrent: true,
          isApplied: false,
        },
      ],
    });
  });
  afterEach(cleanup);

  it('keeps the current edit mode when flushing fails and retries without remounting the editor', async () => {
    mocks.listConversations.mockResolvedValue({ conversations: [] });
    mocks.applyState.mockResolvedValue({ status: 'in_sync' });
    await act(async () => useWorkbenchStore.getState().changePageMode('page_a', 'edit'));
    mocks.flush.mockRejectedValueOnce(new Error('草稿保存失败'));
    render(<PageSession {...props} active />, {
      wrapper: ({ children }) => <Toaster toastManager={toast}>{children}</Toaster>,
    });
    fireEvent.click(await screen.findByRole('button', { name: '逻辑' }));
    await waitFor(() => expect(screen.getByText('草稿保存失败')).toBeTruthy());
    expect(screen.getByRole('button', { name: '视图' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: '逻辑' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '逻辑' }).getAttribute('aria-pressed')).toBe(
        'true',
      ),
    );
    expect(mocks.flush).toHaveBeenCalledTimes(2);
    expect(mocks.editorMounted).toHaveBeenCalledTimes(1);
  });

  it('saves only the active page once per shortcut', async () => {
    mocks.listConversations.mockResolvedValue({ conversations: [] });
    mocks.applyState.mockResolvedValue({ status: 'draft_unsaved' });
    mocks.saveRevision.mockResolvedValue({
      revisionId: 'revision_2',
      workingVersion: 2,
      schema,
    });
    const second = {
      ...props,
      active: false,
      pageId: 'page_b',
      editorRef: { current: null },
    };
    const view = render(
      <>
        <PageSession {...props} active />
        <div data-testid='second-page'>
          <PageSession {...second} />
        </div>
      </>,
    );
    await waitFor(() =>
      expect(
        screen
          .getAllByRole('button', { name: '保存' })
          .some((button) => !(button as HTMLButtonElement).disabled),
      ).toBe(true),
    );
    await act(async () => fireEvent.keyDown(window, { key: 's', ctrlKey: true }));
    await waitFor(() => expect(mocks.saveRevision).toHaveBeenCalledWith('project_1', 'page_a', 2));
    expect(mocks.saveRevision).toHaveBeenCalledOnce();
    mocks.saveRevision.mockClear();

    await act(async () =>
      view.rerender(
        <>
          <PageSession {...props} active={false} />
          <div data-testid='second-page'>
            <PageSession {...second} active />
          </div>
        </>,
      ),
    );
    await waitFor(() => {
      const save = within(screen.getByTestId('second-page')).getByRole('button', {
        name: '保存',
      });
      expect((save as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(mocks.saveRevision).toHaveBeenCalledWith('project_1', 'page_b', 2));
    expect(mocks.saveRevision).toHaveBeenCalledOnce();
    // In edit mode the retained hidden chat toolbar must not dispatch a second save.
    await act(async () => useWorkbenchStore.getState().changePageMode('page_b', 'edit'));
    await waitFor(() => expect(screen.getByRole('button', { name: '逻辑' })).toBeTruthy());
    mocks.saveRevision.mockClear();
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(mocks.saveRevision).toHaveBeenCalledTimes(1));
    expect(mocks.saveRevision).toHaveBeenCalledWith('project_1', 'page_b', 2);
  });

  it('continues an Agent draft through visual editing, explicit save and Apply', async () => {
    mocks.applyState.mockResolvedValue({ status: 'in_sync' });
    mocks.listConversations.mockResolvedValue({
      conversations: [{ conversationId: 'conversation_1' }],
    });
    mocks.listMessages.mockResolvedValue({
      messages: [
        {
          runId: 'run_1',
          sequence: 1,
          role: 'user',
          content: { version: '1', blocks: [{ type: 'text', text: '重置页面' }] },
        },
      ],
    });
    mocks.getAgentRun.mockResolvedValue({
      run: { runId: 'run_1', pageId: 'page_a', status: 'reasoning' },
    });
    let listener: { onEvent: (event: unknown) => void } | undefined;
    mocks.subscribeAgentEvents.mockImplementation(
      (_projectId: string, _runId: string, next: { onEvent: (event: unknown) => void }) => {
        listener = next;
        return () => undefined;
      },
    );

    render(<PageSession {...props} active />);
    await waitFor(() => expect(listener).toBeDefined());
    expect(mocks.editorMounted).not.toHaveBeenCalled();

    const agentSchema = {
      ...schema,
      elements: { element_root: { type: 'container', props: { height: 320 } } },
    };
    mocks.workingState.mockClear();
    mocks.workingState.mockResolvedValue({
      revisionId: 'revision_1',
      workingVersion: 3,
      schema: agentSchema,
    });
    listener!.onEvent({
      version: '1',
      eventId: 1,
      sequence: 1,
      type: 'working.committed',
      runId: 'run_1',
      projectId: 'project_1',
      pageId: 'page_a',
      requestId: 'request_1',
      occurredAt: '2026-09-23T00:00:00.000Z',
      payload: { baseWorkingVersion: 2, resultWorkingVersion: 3, operationCount: 1 },
    });

    await waitFor(() => expect(mocks.workingState).toHaveBeenCalledWith('project_1', 'page_a'));
    expect(mocks.editorMounted).not.toHaveBeenCalled();
    await act(async () => useWorkbenchStore.getState().changePageMode('page_a', 'edit'));
    await waitFor(() =>
      expect(screen.getByLabelText('画布 Schema').textContent).toBe(JSON.stringify(agentSchema)),
    );
    mocks.getAgentRun.mockResolvedValue({
      run: { runId: 'run_1', pageId: 'page_a', status: 'completed', resultWorkingVersion: 3 },
    });
    listener!.onEvent({
      version: '1',
      eventId: 2,
      sequence: 2,
      type: 'run.completed',
      runId: 'run_1',
      projectId: 'project_1',
      pageId: 'page_a',
      requestId: 'request_1',
      occurredAt: '2026-09-23T00:00:01.000Z',
      payload: { outcome: 'changed', resultWorkingVersion: 3 },
    });
    const finalSchema = {
      ...agentSchema,
      elements: { element_root: { type: 'container', props: { height: 320, padding: 24 } } },
    };
    mocks.applyWorkingOperations.mockResolvedValue({
      revisionId: 'revision_1',
      workingVersion: 4,
      schema: finalSchema,
    });
    const toolbar = () => within(screen.getByTestId('editor-toolbar'));
    const save = () => toolbar().getByRole<HTMLButtonElement>('button', { name: '保存' });
    const apply = () => toolbar().getByRole<HTMLButtonElement>('button', { name: '应用到项目' });
    const canvas = () => screen.getByRole<HTMLButtonElement>('button', { name: '编辑画布' });
    await waitFor(() => expect(canvas().disabled).toBe(false));
    const editorMountCount = mocks.editorMounted.mock.calls.length;
    mocks.applyState.mockResolvedValue({ status: 'draft_unsaved' });
    fireEvent.click(canvas());
    await waitFor(() =>
      expect(mocks.applyWorkingOperations).toHaveBeenCalledWith('project_1', 'page_a', 3, [
        {
          operation: 'updateElementProps',
          elementId: 'element_root',
          set: { padding: 24 },
        },
      ]),
    );
    await waitFor(() => expect(save().disabled).toBe(false));
    expect(apply().disabled).toBe(true);

    const saved = { schema: finalSchema, revisionId: 'revision_2', workingVersion: 5 };
    mocks.saveRevision.mockResolvedValue(saved);
    mocks.workingState.mockResolvedValue(saved);
    mocks.applyState.mockResolvedValue({
      status: 'saved_pending_apply',
      savedRevisionId: saved.revisionId,
      workingVersion: saved.workingVersion,
    });
    fireEvent.click(save());
    await waitFor(() => expect(apply().disabled).toBe(false));
    expect(mocks.apply).not.toHaveBeenCalled();

    mocks.applyState.mockResolvedValue({ status: 'in_sync' });
    fireEvent.click(apply());
    await waitFor(() =>
      expect(mocks.apply).toHaveBeenCalledWith(
        'project_1',
        'page_a',
        'revision_2',
        5,
        expect.any(String),
      ),
    );
    expect(mocks.editorMounted).toHaveBeenCalledTimes(editorMountCount);
  });
});
