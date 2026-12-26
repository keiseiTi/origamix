import { useBackendServices } from '@/services/context';

import { pageTaskUpdates } from '@/hooks/project-page-task';
import { useCallback, useEffect, useRef } from 'react';
import { toast } from '@/lib/workbench-toast';
import { type ProjectAgentRun } from '@origamix/shared';

import { useWorkspaceStore } from '@/store/workspace';

export const useProjectPages = (projectId: string, runs: ProjectAgentRun[]) => {
  const { projectsService, notifyProjectPagesChanged } = useBackendServices();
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
    const changed =
      pages.length !== current.pages.length ||
      pages.some(
        (page, index) =>
          page.id !== current.pages[index]?.id ||
          page.name !== current.pages[index]?.name ||
          page.slug !== current.pages[index]?.fileName,
      );
    if (!changed) return true;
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
    notifyProjectPagesChanged(projectId);
    return true;
  }, [projectId, projectsService, notifyProjectPagesChanged]);

  // Pagination keeps existing Run objects. Only a new or changed step can affect the project.
  const previousRuns = useRef(new Map<string, ProjectAgentRun>());
  useEffect(
    () => () => {
      refreshVersion.current = null;
      previousRuns.current = new Map();
    },
    [projectId],
  );

  useEffect(() => {
    const previous = previousRuns.current;
    const next = new Map(
      runs.filter((run) => run.projectId === projectId).map((run) => [run.runId, run]),
    );
    const latest = runs.at(-1);
    const pagination =
      previous.size > 0 &&
      next.size > previous.size &&
      latest &&
      previous.get(latest.runId) === latest &&
      [...previous.values()].every((run) => next.get(run.runId) === run);
    previousRuns.current = next;
    if (pagination) return;
    let pagesChanged = false;
    for (const run of next.values()) {
      const prior = previous.get(run.runId);
      if (prior === run) continue;
      const oldSteps = new Map(prior?.steps.map((step) => [step.stepId, step]));
      for (const step of run.steps) {
        const receipt = step.receipt;
        if (!receipt) continue;
        const old = oldSteps.get(step.stepId);
        if (
          (step.kind === 'create_page' || step.kind === 'delete_page') &&
          step.status === 'completed' &&
          (old?.status !== 'completed' || old.receipt?.pageId !== receipt.pageId)
        )
          pagesChanged = true;
        if (!prior || !receipt.pageConversationId || !receipt.pageRunId) continue;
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
    if (!pagesChanged) return;
    const refresh = refreshPages();
    const version = refreshVersion.current;
    void refresh.catch(() => {
      if (version === refreshVersion.current)
        toast.add({ type: 'error', title: '页面列表同步失败，请重新打开项目' });
    });
  }, [runs, projectId, refreshPages]);
  return refreshPages;
};
