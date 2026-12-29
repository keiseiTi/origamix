import { errorMessage } from '@/lib/error-message';
import { useWorkbench } from '@/store/workbench';
import { useBackendServices } from '@/services/context';
import { BackendConnectionChangedError } from '@/services/request';
import { useEffect } from 'react';

export const useWorkspaceInitialization = (): void => {
  const { useWorkspaceStore } = useWorkbench();
  const {
    projectsService,
    client: { subscribeBackendStatus },
  } = useBackendServices();
  useEffect(() => {
    let active = true;
    let sequence = 0;
    const restore = async (): Promise<void> => {
      const request = ++sequence;
      try {
        const projectRecords = await projectsService.list();
        const projects = projectRecords.map((project) => ({
          id: project.id,
          name: project.name,
          path: project.path,
          manifestMissing: project.manifestMissing,
          runtime: project.navigation?.runtime,
          layoutEnabled: project.navigation?.layoutEnabled,
          loginPageId: project.navigation?.loginPageId,
          pages: project.pages.map((page) => ({
            id: page.id,
            name: page.name,
            fileName: page.slug,
          })),
        }));
        if (active && request === sequence) useWorkspaceStore.getState().restoreWorkspace(projects);
      } catch (error) {
        if (active && request === sequence && !(error instanceof BackendConnectionChangedError))
          useWorkspaceStore
            .getState()
            .failWorkspaceRestore(errorMessage(error, '无法加载项目和页面'));
      }
    };
    const initial = window.setTimeout(() => void restore(), 0);
    const unsubscribe = subscribeBackendStatus((status) => {
      window.clearTimeout(initial);
      if (status === 'ready') {
        void restore();
      } else {
        sequence += 1;
        if (status === 'unavailable')
          useWorkspaceStore.getState().failWorkspaceRestore('后端服务暂时不可用');
      }
    });
    return () => {
      window.clearTimeout(initial);
      unsubscribe();
      active = false;
    };
  }, [projectsService, subscribeBackendStatus, useWorkspaceStore]);
};
