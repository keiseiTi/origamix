// @vitest-environment happy-dom
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { act, render, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ExtensionPage } from '@/extension-page';
import { editorRefForPage, useWorkspaceStore } from '@/store/workspace';

it('blocks extension navigation on failed flush and permits a later retry', async () => {
  const flush = vi
    .fn()
    .mockRejectedValueOnce(new Error('save failed'))
    .mockResolvedValue(undefined);
  editorRefForPage('active').current = { flush };
  useWorkspaceStore.setState({
    activeTabId: 'active',
    conversationDrafts: { active: { '': 'draft' } },
  });
  const pages = [{ path: '/sample', label: 'Sample', component: () => null }];
  const router = createMemoryRouter([{ path: '*', element: <ExtensionPage pages={pages} /> }]);
  const view = render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  try {
    await act(async () => {
      await router.navigate('/sample');
    });
    await waitFor(() => expect(useWorkspaceStore.getState().transitionError).toBe('save failed'));
    expect(router.state.location.pathname).toBe('/');
    expect(useWorkspaceStore.getState().conversationDrafts.active?.['']).toBe('draft');
    await act(async () => {
      await router.navigate('/sample');
    });
    await waitFor(() => expect(router.state.location.pathname).toBe('/sample'));
    expect(flush).toHaveBeenCalledTimes(2);
  } finally {
    view.unmount();
    router.dispose();
    editorRefForPage('active').current = null;
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  }
});
