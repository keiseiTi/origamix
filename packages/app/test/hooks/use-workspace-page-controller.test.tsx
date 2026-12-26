// @vitest-environment happy-dom
import type { ReactNode } from 'react';

import { WorkbenchProvider } from '@/store/workbench-provider';
import { useWorkspaceNavigation } from '@/store/workspace-navigation';

import { createBackendServices } from '@/services/backend';
import { createHttpClient } from '@/services/request';
import { useBackendServices } from '@/services/context';
import { pageOperationKey } from '@/store/pending-operations';

import { defaultWorkbench, useWorkbench, createWorkbench } from '@/store/workbench';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useWorkspacePageController } from '@/features/workspace/hooks/use-workspace-page-controller';

const { editorRefForPage, useWorkbenchStore } = defaultWorkbench;

afterEach(() => {
  cleanup();
  useWorkbenchStore.setState(useWorkbenchStore.getInitialState(), true);
});

describe('workspace page operations', () => {
  it('retains pages on failed saves and shares the save barrier across selection, closing and preview', async () => {
    const pages = [
      { id: 'a', name: 'A', fileName: 'a' },
      { id: 'b', name: 'B', fileName: 'b' },
    ];
    defaultWorkbench.useWorkspaceStore.setState({
      projects: [{ id: 'project', name: 'Project', path: '/project', pages }],
    });
    useWorkbenchStore.setState({
      openPages: pages.map((page) => ({
        ...page,
        projectId: 'project',
        mode: 'edit',
        status: null,
      })),
      activeTabId: 'a',
      conversationDrafts: { a: { '': 'retained draft' } },
    });
    const onPageSelected = vi.fn();
    const firstSave = vi
      .fn()
      .mockRejectedValueOnce(new Error('save failed'))
      .mockResolvedValue(undefined);
    const secondSave = vi.fn().mockResolvedValue(undefined);
    const hook = renderHook(() => useWorkspacePageController({ onPageSelected }));
    editorRefForPage('a').current = {
      flush: firstSave,
    };
    editorRefForPage('b').current = {
      flush: secondSave,
    };

    await act(async () => hook.result.current.selectPage('b'));
    expect(useWorkbenchStore.getState().activeTabId).toBe('a');
    expect(useWorkbenchStore.getState().conversationDrafts.a?.['']).toBe('retained draft');
    expect(useWorkbenchStore.getState().transitionError).toBe('save failed');
    expect(onPageSelected).not.toHaveBeenCalled();
    await act(async () => hook.result.current.selectPage('b'));
    expect(useWorkbenchStore.getState().activeTabId).toBe('b');
    expect(onPageSelected).toHaveBeenCalledOnce();
    expect(useWorkbenchStore.getState().transitionError).toBeNull();

    let release!: () => void;
    firstSave.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    let closing!: Promise<void>;
    await act(async () => {
      closing = hook.result.current.closePage('a');
    });
    expect(firstSave).toHaveBeenCalledTimes(3);
    expect(useWorkbenchStore.getState().openPages).toHaveLength(2);
    const savesBeforePreview = secondSave.mock.calls.length;
    await act(async () => useWorkbenchStore.getState().changePageMode('b', 'preview'));
    expect(secondSave).toHaveBeenCalledTimes(savesBeforePreview);
    expect(useWorkbenchStore.getState().openPages.find((page) => page.id === 'b')?.mode).toBe(
      'edit',
    );
    await act(async () => {
      release();
      await closing;
    });
    expect(useWorkbenchStore.getState().openPages.map((page) => page.id)).toEqual(['b']);

    secondSave.mockClear();
    secondSave.mockRejectedValueOnce(new Error('preview save failed'));
    await act(async () => useWorkbenchStore.getState().changePageMode('b', 'preview'));
    expect(useWorkbenchStore.getState().transitionError).toBe('preview save failed');
    expect(useWorkbenchStore.getState().openPages[0]?.mode).toBe('edit');
    await act(async () => useWorkbenchStore.getState().changePageMode('b', 'preview'));
    expect(useWorkbenchStore.getState().openPages[0]?.mode).toBe('preview');
    expect(secondSave).toHaveBeenCalledTimes(2);
    expect(useWorkbenchStore.getState().transitionError).toBeNull();

    // Only the browser owns unsent drafts in retained editors: the preview
    // barrier only flushes the page being previewed.
    useWorkbenchStore.setState((state) => ({
      openPages: [
        { ...state.openPages[0]!, mode: 'edit' },
        {
          id: 'page_inactive',
          projectId: 'project',
          name: 'Inactive',
          fileName: '',
          mode: 'edit',
          status: null,
        },
        {
          id: 'other',
          projectId: 'other_project',
          name: 'Other',
          fileName: 'other',
          mode: 'edit',
          status: null,
        },
      ],
    }));
    const inactiveSave = vi
      .fn()
      .mockRejectedValueOnce(new Error('inactive draft failed'))
      .mockResolvedValue(undefined);
    const otherSave = vi.fn();
    editorRefForPage('page_inactive').current = { flush: inactiveSave };
    editorRefForPage('other').current = { flush: otherSave };
    await act(async () => useWorkbenchStore.getState().changePageMode('b', 'preview'));
    expect(useWorkbenchStore.getState().transitionError).toBeNull();
    expect(useWorkbenchStore.getState().openPages[0]?.mode).toBe('preview');
    expect(inactiveSave).not.toHaveBeenCalled();
    expect(otherSave).not.toHaveBeenCalled();
  });
});

it('keeps a late project response, editor barrier, draft and pending mutation in their owning space', async () => {
  sessionStorage.clear();
  const local = { kind: 'local', workspaceId: 'same', name: 'Local' } as const;
  const cloud = { kind: 'cloud', workspaceId: 'same', name: 'Cloud' } as const;
  const makeBackend = () =>
    createBackendServices(
      createHttpClient({
        getConnection: async () => {
          throw new Error('Unexpected network request');
        },
      }),
    );
  const a = makeBackend(),
    b = makeBackend();
  const timestamp = '2026-01-01T00:00:00Z';
  const records = (name: string) => [
    {
      id: 'project',
      name,
      status: 1,
      createdAt: timestamp,
      lastOpenedAt: timestamp,
      pages: [
        {
          id: 'page',
          name,
          slug: 'page',
          projectId: 'project',
          relativePath: 'src/pages/page',
          status: 1,
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      ],
    },
  ];
  let finish!: (value: ReturnType<typeof records>) => void;
  const pending = new Promise<ReturnType<typeof records>>((resolve) => {
    finish = resolve;
  });
  a.projectsService.list = vi.fn(async () => records('A'));
  b.projectsService.list = vi.fn(() => pending);
  const services = {
    backend: a,
    workspaces: {
      list: () => [local, cloud],
      backendFor: ({ kind }: { kind: string }) => (kind === 'local' ? a : b),
    },
  };
  const hook = renderHook(
    () => ({
      workbench: useWorkbench(),
      nav: useWorkspaceNavigation()!,
      backend: useBackendServices(),
    }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <WorkbenchProvider services={services}>{children}</WorkbenchProvider>
      ),
    },
  );
  const first = hook.result.current.workbench;
  await waitFor(() => expect(first.useWorkspaceStore.getState().projects[0]?.name).toBe('A'));
  const state = first.useWorkbenchStore.getState();
  state.selectPage('page');
  state.setConversationDraft('page', 'chat', 'retained');
  const key = pageOperationKey('project', 'page');
  first.usePendingOperations.getState().reserveAgent(key, 'request');
  const flush = vi
    .fn()
    .mockRejectedValueOnce(new Error('save failed'))
    .mockResolvedValue(undefined);
  first.editorRefForPage('page').current = { flush };
  await act(() => hook.result.current.nav.select(cloud));
  expect(hook.result.current.backend).toBe(a);
  await act(() => hook.result.current.nav.select(cloud));
  const second = hook.result.current.workbench;
  expect(hook.result.current.backend).toBe(b);
  expect(second.capabilities.delivery).toBe('zip');
  expect(second.usePendingOperations.getState().agentPreparations[key]).toBeUndefined();
  await act(() => hook.result.current.nav.select(local));
  finish(records('B'));
  await waitFor(() => expect(second.useWorkspaceStore.getState().projects[0]?.name).toBe('B'));
  expect(first.useWorkspaceStore.getState().projects[0]?.name).toBe('A');
  second.useWorkbenchStore.getState().selectPage('page');
  second.useWorkbenchStore.getState().setConversationDraft('page', 'chat', 'other');
  await act(() => hook.result.current.nav.select(cloud, { id: 'page', projectId: 'project' }));
  expect(hook.result.current.workbench).toBe(second);
  expect(second.editorRefForPage('page').current).toBeNull();
  expect(flush).toHaveBeenCalledTimes(3);
  expect(first.usePendingOperations.getState().agentPreparations[key]).toBe('request');
  expect(createWorkbench(local).useWorkbenchStore.getState().conversationDrafts.page?.chat).toBe(
    'retained',
  );
  expect(createWorkbench(cloud).useWorkbenchStore.getState().conversationDrafts.page?.chat).toBe(
    'other',
  );
  expect(createWorkbench(local).usePendingOperations.getState().agentPreparations).toEqual({});
  sessionStorage.clear();
});
