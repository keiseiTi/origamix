import { notifyProjectPagesChanged } from '@/services/project-page-events';
import { pageTaskUpdates } from '@/hooks/project-page-task';
import { useCallback, useEffect, useRef } from 'react';
import { toast } from '@/lib/workbench-toast';
import { type ProjectAgentRun } from '@origamix/shared';
import { projectsService } from '@/services/projects';
import { useWorkspaceStore } from '@/store/workspace';

export const useProjectPages = (projectId: string, runs: ProjectAgentRun[]) => {
  const refreshVersion = useRef<symbol | null>(null);
  const refreshPages = useCallback(async () => {
    const version = Symbol();
    refreshVersion.current = version;
    const current = useWorkspaceStore
      .getState()
      .projects.find((project) => project.id === projectId);
    if (!current) return false;
    const pages = await projectsService.pages(projectId);
    const store = useWorkspaceStore.getState();
    if (
      version !== refreshVersion.current ||
      store.projects.find((project) => project.id === projectId)?.pages !== current.pages
    )
      return false;
    const available = new Set(pages.map((page) => page.id));
    const removed = current.pages.filter((page) => !available.has(page.id)).map((page) => page.id);
    if (removed.length) store.removePages(removed);
    store.setProjects((projects) =>
      projects.map((project) =>
        project.id === projectId
          ? {
              ...project,
              pages: pages.map((page) => ({ id: page.id, name: page.name, fileName: page.slug })),
            }
          : project,
      ),
    );
    if (
      pages.length !== current.pages.length ||
      pages.some(
        (page, index) =>
          page.id !== current.pages[index]?.id ||
          page.name !== current.pages[index]?.name ||
          page.slug !== current.pages[index]?.fileName,
      )
    )
      notifyProjectPagesChanged(projectId);
    return true;
  }, [projectId]);

  const previousRuns = useRef<ProjectAgentRun[]>([]);
  useEffect(() => {
    for (const run of runs) {
      const prior = previousRuns.current.find(
        (item) => item.projectId === projectId && item.runId === run.runId,
      );
      if (!prior || prior === run) continue;
      for (const step of run.steps) {
        const receipt = step.receipt;
        if (!receipt?.pageConversationId || !receipt.pageRunId) continue;
        const old = prior.steps.find((item) => item.stepId === step.stepId);
        if (old?.status === step.status && old.receipt?.pageRunId === receipt.pageRunId) continue;
        pageTaskUpdates.setState({
          update: {
            projectId,
            pageId: receipt.pageId,
            conversationId: receipt.pageConversationId,
            runId: receipt.pageRunId,
          },
        });
      }
    }
    previousRuns.current = runs;
  }, [runs, projectId]);

  const changedPages = runs
    .flatMap((run) =>
      run.steps.flatMap((step) =>
        (step.kind === 'create_page' || step.kind === 'delete_page') &&
        step.status === 'completed' &&
        step.receipt
          ? [`${step.kind}:${step.receipt.pageId}`]
          : [],
      ),
    )
    .join(',');
  useEffect(() => {
    let detached = false;
    if (changedPages)
      void refreshPages().catch(() => {
        if (!detached) toast.add({ type: 'error', title: '页面列表同步失败，请重新打开项目' });
      });
    return () => {
      detached = true;
      refreshVersion.current = null;
    };
  }, [changedPages, refreshPages]);

  return refreshPages;
};
