import {
  notifyProjectPagesChanged,
  subscribeProjectPagesChanged,
} from '@/services/project-page-events';
import { toast } from '@/lib/workbench-toast';
import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import {
  previewApplicationProposal,
  type ApplicationProposal,
  applicationIssue,
  PROJECT_SETTINGS_AGENT_ACTIVE,
  equalJson,
  projectShellIssue,
  type ProjectSettings,
} from '@origamix/shared';
import { projectsService } from '@/services/projects';
import { ApiRequestError } from '@/services/request';
import { useWorkspaceStore } from '@/store/workspace';
import { reconcileProjectSettings } from './reconcile-project';

const hasChanges = ({ draft, baseline }: { draft: ProjectSettings; baseline: ProjectSettings }) =>
  !equalJson(draft.application, baseline.application) ||
  !equalJson(draft.shell, baseline.shell) ||
  !equalJson(draft.layout, baseline.layout) ||
  !equalJson(draft.routing, baseline.routing);

/** One retained draft shared by the form and layout renderer. */
export const useProjectSettingsSession = (projectId: string) => {
  const [form, renderForm] = useState<{
    draft: ProjectSettings;
    baseline: ProjectSettings;
    stale: boolean;
    latest?: ProjectSettings;
  }>();
  const current = useRef(form);
  const publish = useCallback((next: typeof form) => {
    current.current = next;
    renderForm(next);
  }, []);
  const activeForm = form?.draft.projectId === projectId ? form : undefined;
  const { draft, baseline, stale, latest } = activeForm ?? {};
  const generation = useRef(0);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const setDraft = (update: SetStateAction<ProjectSettings | undefined>) => {
    const form = current.current;
    if (!form || form.draft.projectId !== projectId || saving.current) return;
    const next = typeof update === 'function' ? update(form.draft) : update;
    if (!next || next.projectId !== projectId) return;
    publish({ ...form, draft: next });
  };

  useEffect(() => {
    generation.current += 1;
    current.current = undefined;
    saving.current = false;
    const controller = new AbortController();
    void projectsService
      .settings(projectId)
      .then((next) => {
        if (!controller.signal.aborted) {
          if (next.projectId !== projectId) throw new Error('读取的设置与当前项目不一致');
          publish({ draft: next, baseline: next, stale: false });
          setError(undefined);
          setBusy(false);
        }
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : '读取配置失败');
      });
    return () => {
      generation.current += 1;
      controller.abort();
    };
  }, [projectId, attempt, publish]);

  const hasDraft = Boolean(draft);
  const [pageChanges, setPageChanges] = useState(0);
  const observedPageChanges = useRef(0);
  useEffect(
    () => subscribeProjectPagesChanged(projectId, () => setPageChanges((value) => value + 1)),
    [projectId],
  );
  useEffect(() => {
    if (busy || !hasDraft || pageChanges === observedPageChanges.current) return;
    let disposed = false;
    void projectsService
      .settings(projectId)
      .then((next) => {
        const form = current.current;
        if (disposed || saving.current || form?.draft.projectId !== projectId) return;
        if (next.projectId !== projectId) throw new Error('读取的设置与当前项目不一致');
        observedPageChanges.current = pageChanges;
        const merged = reconcileProjectSettings(form.baseline, form.draft, next);
        if (merged.conflicts.length) {
          publish({
            ...form,
            draft: { ...form.draft, pages: next.pages },
            stale: true,
            latest: next,
          });
        } else {
          publish({ draft: merged.draft, baseline: next, stale: false });
          setError(projectShellIssue(merged.draft.shell, next.pages) ?? undefined);
        }
      })
      .catch((reason: unknown) => {
        if (!disposed) setError(reason instanceof Error ? reason.message : '无法刷新项目页面列表');
      });
    return () => {
      disposed = true;
    };
  }, [busy, hasDraft, pageChanges, projectId, publish]);

  const readDraft = () => {
    const form = current.current;
    return form?.draft.projectId === projectId && !form.stale && !saving.current ? form : undefined;
  };

  const save = async () => {
    const form = readDraft();
    if (!form || !hasChanges(form)) return;
    const snapshot = form.draft;
    const issue =
      projectShellIssue(snapshot.shell, snapshot.pages) ??
      (snapshot.application &&
        applicationIssue(snapshot.application, snapshot.pages, snapshot.shell));
    if (issue) {
      setError(issue);
      return;
    }
    const saveGeneration = generation.current;
    saving.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const next = await projectsService.updateSettings({
        projectId,
        application: snapshot.application,
        expectedHash: form.baseline.manifestHash,
        shell: snapshot.shell,
        layout: snapshot.layout,
        routing: snapshot.routing,
      });
      if (generation.current !== saveGeneration || current.current !== form) return;
      if (next.projectId !== projectId) throw new Error('保存结果与当前项目不一致');
      publish({ draft: next, baseline: next, stale: false });
      notifyProjectPagesChanged(projectId);
      toast.add({ title: '配置已保存', type: 'success' });
      const workspace = useWorkspaceStore.getState();
      workspace.setProjects((projects) =>
        projects.map((project) =>
          project.id === projectId
            ? {
                ...project,
                name: next.name,
                runtime: 'origamix',
                layoutEnabled: next.layout.enabled,
                loginPageId: next.shell.loginPageId,
              }
            : project,
        ),
      );
    } catch (reason) {
      if (generation.current === saveGeneration && current.current === form) {
        if (
          reason instanceof ApiRequestError &&
          reason.status === 409 &&
          reason.code !== PROJECT_SETTINGS_AGENT_ACTIVE
        )
          publish({ ...form, stale: true });
        setError(reason instanceof Error ? reason.message : '保存失败，输入已保留');
      }
    } finally {
      if (generation.current === saveGeneration) {
        saving.current = false;
        setBusy(false);
      }
    }
  };

  const review =
    latest && draft?.projectId === projectId && baseline
      ? reconcileProjectSettings(baseline, draft, latest)
      : undefined;

  const applyLatest = (next: ProjectSettings, merged: ProjectSettings) => {
    const form = current.current;
    if (!form || form.draft.projectId !== projectId) return;
    publish({ draft: merged, baseline: next, stale: false });
    setError(projectShellIssue(merged.shell, merged.pages) ?? undefined);
  };

  const adoptProposal = async (proposal: ApplicationProposal) => {
    const form = readDraft();
    if (!form || hasChanges(form)) throw new Error('请先处理当前配置草稿，再重新生成建议。');
    const readGeneration = generation.current;
    saving.current = true;
    setBusy(true);
    try {
      const next = await projectsService.settings(projectId);
      if (generation.current !== readGeneration || current.current !== form) return false;
      if (next.projectId !== projectId) throw new Error('读取的设置与当前项目不一致');
      applyLatest(next, previewApplicationProposal(next, proposal));
      return true;
    } finally {
      if (generation.current === readGeneration) {
        saving.current = false;
        setBusy(false);
      }
    }
  };

  const reviewLatest = async () => {
    const form = current.current;
    if (!form || form.draft.projectId !== projectId || saving.current) return;
    const readGeneration = generation.current;
    saving.current = true;
    setBusy(true);
    try {
      const next = await projectsService.settings(projectId);
      if (generation.current !== readGeneration || current.current !== form) return;
      if (next.projectId !== projectId) throw new Error('读取的设置与当前项目不一致');
      const result = reconcileProjectSettings(form.baseline, form.draft, next);
      if (result.conflicts.length) publish({ ...form, latest: next });
      else applyLatest(next, result.draft);
    } catch (reason) {
      if (generation.current === readGeneration)
        setError(reason instanceof Error ? reason.message : '无法读取最新配置，草稿已保留');
    } finally {
      if (generation.current === readGeneration) {
        saving.current = false;
        setBusy(false);
      }
    }
  };

  const resolveReview = (keepDraft: boolean) => {
    const form = current.current;
    if (!form?.latest || form.draft.projectId !== projectId || saving.current) return;
    const result = reconcileProjectSettings(form.baseline, form.draft, form.latest, keepDraft);
    applyLatest(form.latest, result.draft);
  };

  return {
    baseline,
    draft,
    setDraft,
    error,
    busy,
    dirty: activeForm ? hasChanges(activeForm) : false,
    stale: Boolean(stale),
    adoptProposal,
    reviewLatest,
    conflicts: review?.conflicts,
    latest,
    resolveReview,
    dismissReview: () => {
      const form = current.current;
      if (form?.latest && form.draft.projectId === projectId && !saving.current)
        publish({ ...form, latest: undefined });
    },
    save,
    reload: () => setAttempt((value) => value + 1),
  };
};
