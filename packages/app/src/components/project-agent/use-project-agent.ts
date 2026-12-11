import { useEffect, useRef, useState } from 'react';
import { toast } from '@/lib/workbench-toast';
import { nanoid } from 'nanoid';
import {
  isProjectAgentConversationList,
  isProjectAgentRun,
  isProjectAgentRunList,
  type ProjectAgentRun,
  type ProjectAgentResume,
  type ProjectAgentDecision,
  type ProjectAgentStart,
} from '@origamix/shared';
import { usePreferencesStore } from '@/store/preferences';
import { projectsService } from '@/services/projects';
import { useWorkspaceStore } from '@/store/workspace';
import { usePendingOperations } from '@/store/pending-operations';
import { ApiRequestError, request } from '@/services/request';

const endpoint = '/projects/agent';
type ConversationList = { id: string; title: string; updatedAt: string }[];

const readPendingRun = async (input: ProjectAgentStart, signal: AbortSignal) => {
  try {
    return await request(
      `${endpoint}/runs/get`,
      { projectId: input.projectId, runId: input.clientRequestId },
      isProjectAgentRun,
      signal,
    );
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) return undefined;
    throw error;
  }
};

export const useProjectAgent = (projectId: string, active: boolean) => {
  const hasModelApiKey = usePreferencesStore((state) => state.hasModelApiKey);
  const configurationRequired = hasModelApiKey === false;
  const selectionKey = `origamix:project-chat:${projectId}`;
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<ConversationList>([]);
  const [runs, setRuns] = useState<ProjectAgentRun[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [pollAttempt, setPollAttempt] = useState(0);
  const requestInFlight = useRef<AbortController | null>(null);
  const unresolved = usePendingOperations((state) => state.projectAgents[projectId]?.input);
  const activeRun = runs.find((run) => run.status === 'running');
  const key = conversationId ?? 'new';
  const input = drafts[key] ?? '';
  const setInput = (text: string) => {
    setDrafts((current) => ({ ...current, [key]: text }));
  };

  useEffect(() => {
    const controller = new AbortController();
    const restore = async () => {
      const pending = usePendingOperations.getState().projectAgents[projectId]?.input;
      const retained = pending ? await readPendingRun(pending, controller.signal) : undefined;
      const items = await request(
        `${endpoint}/conversations/list`,
        { projectId },
        isProjectAgentConversationList,
        controller.signal,
      );
      let selectedId: string | null = null;
      try {
        selectedId = sessionStorage.getItem(selectionKey);
      } catch {
        // The latest conversation is the fallback when window storage is unavailable.
      }
      const preferredId = pending?.conversationId ?? selectedId;
      const latest = items.find(({ id }) => id === preferredId) ?? items[0];
      const selected = retained?.conversationId ?? latest?.id;
      const restored = selected
        ? await request(
            `${endpoint}/conversations/get`,
            { projectId, conversationId: selected },
            isProjectAgentRunList,
            controller.signal,
          )
        : [];
      controller.signal.throwIfAborted();
      setConversations(items);
      setConversationId(selected ?? null);
      setRuns(restored);
      if (pending && retained)
        usePendingOperations
          .getState()
          .finishProjectAgent(projectId, pending.clientRequestId, true);
      else if (pending) setFailure('上一条消息的提交结果尚未确认，可以重试原消息。');
    };
    void restore()
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setFailure(error instanceof Error ? error.message : '无法恢复项目对话');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [projectId, selectionKey, attempt]);

  useEffect(() => {
    if (!conversationId) return;
    try {
      sessionStorage.setItem(selectionKey, conversationId);
    } catch {
      // Run records and history remain available on the server.
    }
  }, [conversationId, selectionKey]);

  useEffect(() => () => requestInFlight.current?.abort(), []);

  const activeRunId = activeRun?.runId;
  useEffect(() => {
    if (!activeRunId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const run = await request(
          `${endpoint}/runs/get`,
          { projectId, runId: activeRunId },
          isProjectAgentRun,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setFailure(undefined);
        setRuns((current) =>
          current.map((item) =>
            item.runId === run.runId &&
            (item.status !== run.status || item.updatedAt !== run.updatedAt)
              ? run
              : item,
          ),
        );
        if (run.status !== 'running') {
          setConversations((current) =>
            current.map((item) =>
              item.id === run.conversationId ? { ...item, updatedAt: run.updatedAt } : item,
            ),
          );
          return;
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        setFailure(error instanceof Error ? error.message : '无法读取项目运行状态');
      }
      timer = setTimeout(() => void poll(), 1500);
    };
    void poll();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [projectId, activeRunId, pollAttempt]);

  const submit = async (message = input.trim(), retryPending = false) => {
    const operations = usePendingOperations.getState();
    const pending = operations.projectAgents[projectId];
    if (
      !message ||
      message.length > 4000 ||
      requestInFlight.current ||
      pending?.inFlight ||
      configurationRequired ||
      loading ||
      activeRun
    )
      return;
    const previous = pending?.input;
    if (
      previous &&
      !retryPending &&
      (previous.message !== message || previous.conversationId !== (conversationId ?? undefined))
    ) {
      setFailure('上一条消息的提交结果尚未确认，请先重试原消息。');
      return;
    }
    const body = previous ?? {
      projectId,
      clientRequestId: nanoid(),
      conversationId: conversationId ?? undefined,
      message,
    };
    operations.setProjectAgent({ input: body, inFlight: true });
    const controller = new AbortController();
    const finish = (confirmed: boolean) =>
      operations.finishProjectAgent(projectId, body.clientRequestId, confirmed);
    controller.signal.addEventListener('abort', () => finish(false), { once: true });
    requestInFlight.current = controller;
    setSending(true);
    setFailure(undefined);
    let startAttempted = false;
    try {
      let run = previous ? await readPendingRun(body, controller.signal) : undefined;
      controller.signal.throwIfAborted();
      if (!run) {
        startAttempted = true;
        run = await request(`${endpoint}/runs/start`, body, isProjectAgentRun, controller.signal);
      }
      controller.signal.throwIfAborted();
      finish(true);
      setInput('');
      setConversationId(run.conversationId);
      if (run.conversationId === conversationId) {
        setRuns((current) =>
          current.some(({ runId }) => runId === run.runId)
            ? current.map((item) => (item.runId === run.runId ? run : item))
            : [...current, run],
        );
      } else {
        setRuns([run]);
      }
      setConversations((current) => [
        {
          id: run.conversationId,
          title: current.find(({ id }) => id === run.conversationId)?.title ?? message,
          updatedAt: run.updatedAt,
        },
        ...current.filter(({ id }) => id !== run.conversationId),
      ]);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (
        startAttempted &&
        error instanceof ApiRequestError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 408 &&
        error.status !== 409
      )
        finish(true);
      else finish(false);
      setFailure(error instanceof Error ? error.message : '项目助手请求失败，请重试');
    } finally {
      if (requestInFlight.current === controller) {
        requestInFlight.current = null;
        if (!controller.signal.aborted) setSending(false);
      }
    }
  };

  const selectConversation = async (id: string | null) => {
    if (requestInFlight.current || activeRun || loading || unresolved) return;
    setFailure(undefined);
    if (id === null) {
      setConversationId(null);
      setRuns([]);
      setDrafts((current) => ({ ...current, new: '' }));
      return;
    }
    const controller = new AbortController();
    requestInFlight.current = controller;
    setLoading(true);
    try {
      const items = await request(
        `${endpoint}/conversations/get`,
        { projectId, conversationId: id },
        isProjectAgentRunList,
        controller.signal,
      );
      controller.signal.throwIfAborted();
      setConversationId(id);
      setRuns(items);
    } catch (error) {
      if (!controller.signal.aborted)
        setFailure(error instanceof Error ? error.message : '无法加载该项目对话');
    } finally {
      if (requestInFlight.current === controller) requestInFlight.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const resumeIdentity = useRef<ProjectAgentResume | null>(null);
  const resume = async (
    runId: string,
    selection: Pick<ProjectAgentResume, 'pageId' | 'optionId' | 'message' | 'newPage'> = {},
  ) => {
    if (requestInFlight.current || activeRun || loading) return;
    const old = resumeIdentity.current;
    const body =
      old &&
      old.runId === runId &&
      old.pageId === selection.pageId &&
      old.optionId === selection.optionId &&
      old.message === selection.message &&
      old.newPage?.name === selection.newPage?.name &&
      old.newPage?.slug === selection.newPage?.slug
        ? old
        : { projectId, runId, submissionId: nanoid(), ...selection };
    resumeIdentity.current = body;
    const controller = new AbortController();
    requestInFlight.current = controller;
    setSending(true);
    setFailure(undefined);
    try {
      const revised = await request(
        `${endpoint}/runs/resume`,
        body,
        isProjectAgentRun,
        controller.signal,
      );
      controller.signal.throwIfAborted();
      setRuns((current) => current.map((item) => (item.runId === runId ? revised : item)));
      resumeIdentity.current = null;
    } catch (error) {
      if (!controller.signal.aborted)
        setFailure(error instanceof Error ? error.message : '无法继续项目任务');
    } finally {
      if (requestInFlight.current === controller) requestInFlight.current = null;
      if (!controller.signal.aborted) setSending(false);
    }
  };

  const decide = async (
    runId: string,
    operationId: string,
    decision: ProjectAgentDecision['decision'],
  ) => {
    if (requestInFlight.current || activeRun || loading) return;
    const controller = new AbortController();
    requestInFlight.current = controller;
    setSending(true);
    setFailure(undefined);
    try {
      const revised = await request(
        `${endpoint}/runs/decide`,
        { projectId, runId, operationId, decision },
        isProjectAgentRun,
        controller.signal,
      );
      controller.signal.throwIfAborted();
      setRuns((current) => current.map((item) => (item.runId === runId ? revised : item)));
    } catch (error) {
      if (!controller.signal.aborted)
        setFailure(error instanceof Error ? error.message : '无法提交删除确认');
    } finally {
      if (requestInFlight.current === controller) requestInFlight.current = null;
      if (!controller.signal.aborted) setSending(false);
    }
  };

  // Update saved/draft receipts when returning from a page tab.
  useEffect(() => {
    if (!active || !conversationId) return;
    const controller = new AbortController();
    void request(
      `${endpoint}/conversations/get`,
      { projectId, conversationId },
      isProjectAgentRunList,
      controller.signal,
    )
      .then((items) => {
        if (controller.signal.aborted) return;
        setRuns((current) =>
          current.map((run) => {
            if (run.status === 'running') return run;
            return (
              items.find((item) => item.runId === run.runId && item.updatedAt >= run.updatedAt) ??
              run
            );
          }),
        );
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [active, projectId, conversationId]);

  const refreshPages = async () => {
    const pages = await projectsService.pages(projectId);
    useWorkspaceStore.getState().setProjects((projects) =>
      projects.map((project) =>
        project.id === projectId
          ? {
              ...project,
              pages: pages.map((page) => ({ id: page.id, name: page.name, fileName: page.slug })),
            }
          : project,
      ),
    );
  };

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
    if (!changedPages) return;
    let detached = false;
    void projectsService
      .pages(projectId)
      .then((pages) => {
        if (detached) return;
        const store = useWorkspaceStore.getState();
        const available = new Set(pages.map((page) => page.id));
        const removed =
          store.projects
            .find((project) => project.id === projectId)
            ?.pages.filter((page) => !available.has(page.id))
            .map((page) => page.id) ?? [];
        if (removed.length) store.removePages(removed);
        store.setProjects((projects) =>
          projects.map((project) =>
            project.id === projectId
              ? {
                  ...project,
                  pages: pages.map((page) => ({
                    id: page.id,
                    name: page.name,
                    fileName: page.slug,
                  })),
                }
              : project,
          ),
        );
      })
      .catch(() => undefined);
    return () => {
      detached = true;
    };
  }, [changedPages, projectId]);

  return {
    input,
    setInput,
    resume,
    decide,
    refreshPages,
    runs,
    activeRun,
    loading,
    sending,
    failure,
    configurationRequired,
    submit,
    conversationId,
    conversations,
    selectConversation,
    conversationActionsDisabled: loading || sending || Boolean(activeRun || unresolved),
    retryLoad: () => {
      setLoading(true);
      setFailure(undefined);
      setAttempt((value) => value + 1);
    },
    retrySubmit: unresolved ? () => submit(unresolved.message, true) : undefined,
    retryStatus: () => setPollAttempt((value) => value + 1),
    cancel: async () => {
      if (!activeRun) return;
      try {
        await request(
          `${endpoint}/runs/cancel`,
          { projectId, runId: activeRun.runId },
          isProjectAgentRun,
        );
      } catch (error) {
        toast.add({
          title: error instanceof Error ? error.message : '无法停止项目助手',
          type: 'error',
        });
      }
    },
  };
};
