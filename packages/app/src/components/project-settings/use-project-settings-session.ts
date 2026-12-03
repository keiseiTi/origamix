import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import {
  PROJECT_SETTINGS_AGENT_ACTIVE,
  applyLayoutOperations,
  isLayoutAssistantResult,
  type LayoutAssistantRequest,
  type LayoutAssistantResult,
  equalJson,
  projectShellIssue,
  type ProjectSettings,
} from '@origamix/shared';
import { projectsService } from '@/services/projects';
import { ApiRequestError, request } from '@/services/request';
import { projectSettingsTabId, useWorkspaceStore } from '@/store/workspace';
import { reconcileProjectSettings } from './reconcile-project-settings';

const hasChanges = ({ draft, baseline }: { draft: ProjectSettings; baseline: ProjectSettings }) =>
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
  const assistantRequest = useRef<AbortController | null>(null);
  const [assistantRunning, setAssistantRunning] = useState(false);
  const [lastChange, setLastChange] = useState<{
    before: ProjectSettings;
    after: ProjectSettings;
  }>();
  const stopAssistant = () => {
    assistantRequest.current?.abort();
    assistantRequest.current = null;
    setAssistantRunning(false);
  };
  const [attempt, setAttempt] = useState(0);
  const [saved, setSaved] = useState(false);
  const setDraft = (update: SetStateAction<ProjectSettings | undefined>) => {
    const form = current.current;
    if (!form || form.draft.projectId !== projectId || saving.current || assistantRequest.current)
      return;
    const next = typeof update === 'function' ? update(form.draft) : update;
    if (!next || next.projectId !== projectId) return;
    publish({ ...form, draft: next });
    setSaved(false);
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
          setSaved(false);
          setBusy(false);
          setAssistantRunning(false);
        }
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : '读取配置失败');
      });
    return () => {
      generation.current += 1;
      controller.abort();
      assistantRequest.current?.abort();
      assistantRequest.current = null;
    };
  }, [projectId, attempt, publish]);

  const readDraft = () => {
    const form = current.current;
    return form?.draft.projectId === projectId &&
      !form.stale &&
      !saving.current &&
      !assistantRequest.current
      ? form
      : undefined;
  };

  const runAssistant = async (
    message: string,
    history: LayoutAssistantRequest['history'],
  ): Promise<
    { result: LayoutAssistantResult; before?: ProjectSettings; after?: ProjectSettings } | undefined
  > => {
    const form = readDraft();
    if (!form) return;
    const controller = new AbortController();
    const requestGeneration = generation.current;
    const before = form.draft;
    assistantRequest.current = controller;
    setAssistantRunning(true);
    try {
      const result = await request(
        '/projects/layout-assistant/propose',
        {
          projectId,
          draft: { shell: before.shell, layout: before.layout, routing: before.routing },
          message,
          history,
        } satisfies LayoutAssistantRequest,
        isLayoutAssistantResult,
        controller.signal,
      );
      if (
        assistantRequest.current !== controller ||
        generation.current !== requestGeneration ||
        current.current !== form
      )
        return;
      if (result.kind !== 'proposal') return { result };
      const after = {
        ...before,
        ...applyLayoutOperations(
          { shell: before.shell, layout: before.layout, routing: before.routing },
          result.operations,
          before.pages,
        ),
      };
      if (!hasChanges({ draft: after, baseline: before })) return { result };
      publish({ ...form, draft: after });
      setLastChange({ before, after });
      setError(undefined);
      setSaved(false);
      return { result, before, after };
    } catch (reason) {
      if (assistantRequest.current !== controller || generation.current !== requestGeneration)
        return;
      throw reason;
    } finally {
      if (assistantRequest.current === controller) {
        assistantRequest.current = null;
        setAssistantRunning(false);
      }
    }
  };

  const undoAssistantChange = () => {
    const form = readDraft();
    if (!form || !lastChange || form.draft !== lastChange.after) return;
    publish({ ...form, draft: lastChange.before });
    setLastChange(undefined);
    setSaved(false);
  };

  const save = async () => {
    const form = readDraft();
    if (!form || !hasChanges(form)) return;
    const snapshot = form.draft;
    const issue = projectShellIssue(snapshot.shell, snapshot.pages);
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
        shell: snapshot.shell,
        layout: snapshot.layout,
        routing: snapshot.routing,
      });
      if (generation.current !== saveGeneration || current.current !== form) return;
      if (next.projectId !== projectId) throw new Error('保存结果与当前项目不一致');
      publish({ draft: next, baseline: next, stale: false });
      setSaved(true);
      const workspace = useWorkspaceStore.getState();
      if (!next.layout.enabled) workspace.removePages([projectSettingsTabId(projectId)]);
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
    setSaved(false);
    setError(projectShellIssue(merged.shell, merged.pages) ?? undefined);
  };

  const reviewLatest = async () => {
    const form = current.current;
    if (!form || form.draft.projectId !== projectId || saving.current || assistantRequest.current)
      return;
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
    if (
      !form?.latest ||
      form.draft.projectId !== projectId ||
      saving.current ||
      assistantRequest.current
    )
      return;
    const result = reconcileProjectSettings(form.baseline, form.draft, form.latest, keepDraft);
    applyLatest(form.latest, result.draft);
  };

  return {
    draft,
    setDraft,
    assistantRunning,
    runAssistant,
    stopAssistant,
    canUndoAssistantChange: Boolean(
      lastChange && draft === lastChange.after && !busy && !stale && !assistantRunning,
    ),
    undoAssistantChange,
    error,
    busy,
    saved,
    dirty: activeForm ? hasChanges(activeForm) : false,
    stale: Boolean(stale),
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
