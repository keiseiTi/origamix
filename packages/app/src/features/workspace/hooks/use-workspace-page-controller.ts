import { useWorkbench } from '@/store/workbench';
import { type PageDestination } from '@/hooks/project-page-task';
import { useCallback } from 'react';
import { type PageItem } from '@/store/workspace';

export const useWorkspacePageController = ({ onPageSelected }: { onPageSelected: () => void }) => {
  const {
    runWorkspaceTransition,
    useWorkbenchStore,
    useWorkspaceStore,
    useTaskNavigation,
    flushEditor,
  } = useWorkbench();
  const selectPage = useCallback(
    (pageId: string, destination?: PageDestination): Promise<void> =>
      runWorkspaceTransition(pageId, () => {
        const store = useWorkbenchStore.getState();
        if (
          destination &&
          !useWorkspaceStore
            .getState()
            .projects.find((p) => p.id === destination.projectId)
            ?.pages.some((page) => page.id === pageId)
        )
          return;
        store.selectPage(pageId);
        if (destination) {
          useWorkbenchStore.setState((state) => ({
            openPages: state.openPages.map((tab) =>
              tab.id === pageId && tab.projectId === destination.projectId
                ? { ...tab, mode: destination.mode }
                : tab,
            ),
          }));
        }
        useTaskNavigation.setState({
          target: destination?.conversationId
            ? {
                projectId: destination.projectId,
                pageId,
                conversationId: destination.conversationId,
              }
            : undefined,
        });
        onPageSelected();
      }),
    [
      onPageSelected,
      runWorkspaceTransition,
      useTaskNavigation,
      useWorkbenchStore,
      useWorkspaceStore,
    ],
  );

  const closePage = (pageId: string): Promise<void> =>
    runWorkspaceTransition(pageId, () => useWorkbenchStore.getState().closePage(pageId));

  const addPage = (projectId: string, page: PageItem): void => {
    useWorkspaceStore
      .getState()
      .setProjects((current) =>
        current.map((project) =>
          project.id === projectId ? { ...project, pages: [...project.pages, page] } : project,
        ),
      );
    void selectPage(page.id);
  };

  return { flushEditor, selectPage, closePage, addPage };
};
