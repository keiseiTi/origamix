// @vitest-environment happy-dom
import { defaultWorkbench } from '@/store/workbench';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { act, render, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ExtensionPage } from '@/extension-page';

const { editorRefForPage, useWorkbenchStore } = defaultWorkbench;

it('blocks extension navigation on failed flush and permits a later retry', async () => {
  const flush = vi
    .fn()
    .mockRejectedValueOnce(new Error('save failed'))
    .mockResolvedValue(undefined);
  editorRefForPage('active').current = { flush };
  useWorkbenchStore.setState({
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
    await waitFor(() => expect(useWorkbenchStore.getState().transitionError).toBe('save failed'));
    expect(router.state.location.pathname).toBe('/');
    expect(useWorkbenchStore.getState().conversationDrafts.active?.['']).toBe('draft');
    await act(async () => {
      await router.navigate('/sample');
    });
    await waitFor(() => expect(router.state.location.pathname).toBe('/sample'));
    expect(flush).toHaveBeenCalledTimes(2);
  } finally {
    view.unmount();
    router.dispose();
    editorRefForPage('active').current = null;
    useWorkbenchStore.setState(useWorkbenchStore.getInitialState(), true);
  }
});
