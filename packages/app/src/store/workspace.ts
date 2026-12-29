import { errorMessage } from '@/lib/error-message';
import { create } from 'zustand';

export type WorkspaceMode = 'chat' | 'edit' | 'preview';
export type PageLifecycleStatus =
  'in_sync' | 'draft_unsaved' | 'saved_pending_apply' | 'external_change';

export const projectTabId = (projectId: string): string => `project:${projectId}`;

export interface PageItem {
  type?: 'page' | 'project';
  id: string;
  name: string;
  fileName: string;
}

export interface ProjectItem {
  id: string;
  name: string;
  path?: string;
  pages: PageItem[];
  manifestMissing?: boolean;
  runtime?: 'origamix' | 'external';
  layoutEnabled?: boolean;
  loginPageId?: string;
}

export interface OpenPageTab extends PageItem {
  projectId: string;
  mode: WorkspaceMode;
  // Null means the Server has not established the current lifecycle status yet.
  status: PageLifecycleStatus | null;
}

export interface WorkspaceSession {
  activeTabId: string | null;
  openPages: OpenPageTab[];
  conversationDrafts: Record<string, Record<string, string>>;
}

export interface WorkspaceState {
  projects: ProjectItem[];
  initialization:
    { status: 'loading' } | { status: 'ready' } | { status: 'error'; message: string };

  setProjects: (update: ProjectItem[] | ((projects: ProjectItem[]) => ProjectItem[])) => void;
  restoreWorkspace: (projects: ProjectItem[]) => void;
  failWorkspaceRestore: (message: string) => void;
}
export interface WorkbenchState extends WorkspaceSession {
  transitionError: string | null;
  selectPage: (pageId: string) => void;
  closePage: (pageId: string) => void;
  changePageMode: (pageId: string, mode: WorkspaceMode) => Promise<void>;
  setPageStatus: (pageId: string, status: PageLifecycleStatus | null) => void;
  setConversationDraft: (pageId: string, conversationId: string | null, draft: string) => void;
  settleConversationDraft: (
    pageId: string,
    sourceConversationId: string | null,
    conversationId: string,
    submittedText?: string,
  ) => void;
}

const emptySession: WorkspaceSession = {
  activeTabId: null,
  openPages: [],
  conversationDrafts: {},
};
const isMode = (value: unknown): value is WorkspaceMode =>
  value === 'chat' || value === 'edit' || value === 'preview';

const stringRecord = (value: unknown): Record<string, string> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
};

export const parseWorkspaceSession = (raw: string | null): WorkspaceSession => {
  try {
    const value: unknown = JSON.parse(raw ?? 'null');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return emptySession;
    const record = value as Record<string, unknown>;
    const openPages: OpenPageTab[] = [];
    const seen = new Set<string>();
    if (Array.isArray(record.openPages)) {
      for (const value of record.openPages) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
        const tab = value as Record<string, unknown>;
        if (
          typeof tab.id !== 'string' ||
          !tab.id ||
          seen.has(tab.id) ||
          typeof tab.projectId !== 'string' ||
          typeof tab.name !== 'string' ||
          typeof tab.fileName !== 'string' ||
          (tab.type === 'project' && tab.id !== projectTabId(tab.projectId))
        )
          continue;
        seen.add(tab.id);
        openPages.push({
          id: tab.id,
          projectId: tab.projectId,
          name: tab.name,
          fileName: tab.fileName,
          mode:
            tab.type === 'project'
              ? 'chat'
              : isMode(tab.mode) && tab.mode !== 'preview'
                ? tab.mode
                : 'chat',
          ...(tab.type === 'project' ? { type: 'project' as const } : {}),
          status: null,
        });
      }
    }
    const activeTabId = typeof record.activeTabId === 'string' ? record.activeTabId : null;
    return {
      activeTabId,
      openPages,
      conversationDrafts:
        record.conversationDrafts &&
        typeof record.conversationDrafts === 'object' &&
        !Array.isArray(record.conversationDrafts)
          ? Object.fromEntries(
              Object.entries(record.conversationDrafts).map(([pageId, drafts]) => [
                pageId,
                stringRecord(drafts),
              ]),
            )
          : {},
    };
  } catch {
    return emptySession;
  }
};

const readSession = (storageKey: string): WorkspaceSession => {
  try {
    return parseWorkspaceSession(sessionStorage.getItem(storageKey));
  } catch {
    return emptySession;
  }
};

export const pageLocation = (projects: ProjectItem[], pageId: string) => {
  for (const project of projects) {
    if (pageId === projectTabId(project.id) && project.runtime !== 'external')
      return {
        project,
        page: { id: pageId, name: project.name, fileName: '', type: 'project' as const },
      };
    const page = project.pages.find((item) => item.id === pageId);
    if (page) return { project, page };
  }
  return null;
};

const reconcileTabs = (projects: ProjectItem[], tabs: OpenPageTab[]): OpenPageTab[] =>
  tabs.flatMap((tab) => {
    const location = pageLocation(projects, tab.id);
    return location && location.project.id === tab.projectId
      ? [
          {
            ...tab,
            projectId: location.project.id,
            name: location.page.name,
            fileName: location.page.fileName,
            ...(location.page.type ? { type: location.page.type } : {}),
          },
        ]
      : [];
  });

const withoutDrafts = (drafts: WorkspaceSession['conversationDrafts'], keptIds: Set<string>) =>
  Object.fromEntries(Object.entries(drafts).filter(([id]) => keptIds.has(id)));

type PageDraftHandle = { flush: () => Promise<void> };

export const createWorkspaceStores = (scope: string) => {
  const storageKey = 'origamix:view-session:' + scope;
  const clearWorkspaceSession = () => {
    sessionStorage.removeItem(storageKey);
    for (const project of useWorkspaceStore.getState().projects)
      sessionStorage.removeItem(projectConversationKey(project.id));
  };
  const projectConversationKey = (projectId: string) =>
    'origamix:project-chat:' + scope + ':' + projectId;

  const editorRefs = new Map<string, { current: PageDraftHandle | null }>();

  const editorRefForPage = (pageId: string): { current: PageDraftHandle | null } => {
    let ref = editorRefs.get(pageId);
    if (!ref) {
      ref = { current: null };
      editorRefs.set(pageId, ref);
    }
    return ref;
  };

  const flushEditor = async (pageId = useWorkbenchStore.getState().activeTabId): Promise<void> => {
    if (pageId) await editorRefs.get(pageId)?.current?.flush();
  };

  let transitionPending = false;
  const runWorkspaceTransition = async (
    pageId: string,
    action: () => void,
    targetOnly = false,
  ): Promise<void> => {
    if (transitionPending) return;
    transitionPending = true;
    const { activeTabId } = useWorkbenchStore.getState();
    const pageIds = targetOnly ? [pageId] : new Set([activeTabId, pageId]);
    try {
      useWorkbenchStore.setState({ transitionError: null });
      for (const id of pageIds) {
        if (id) await flushEditor(id);
      }
      action();
    } catch (reason) {
      useWorkbenchStore.setState({
        transitionError: errorMessage(reason, '保存失败，请重试'),
      });
    } finally {
      transitionPending = false;
    }
  };

  // Reconcile the retained tabs against the authoritative project listing before publishing it.
  const reconcile = (projects: ProjectItem[]) => {
    // Server page IDs are unique within one backend. Never resolve an ambiguous tab by list order.
    const ids = new Set<string>();
    for (const project of projects) {
      for (const id of [projectTabId(project.id), ...project.pages.map((page) => page.id)]) {
        if (!id || ids.has(id)) throw new Error('空间内的项目或页面标识无效或重复，请刷新项目列表');
        ids.add(id);
      }
    }
    useWorkbenchStore.setState((state) => {
      const openPages = reconcileTabs(projects, state.openPages);
      const openIds = new Set(openPages.map((tab) => tab.id));
      return {
        openPages,
        activeTabId:
          state.activeTabId && openIds.has(state.activeTabId)
            ? state.activeTabId
            : (openPages[0]?.id ?? null),
        conversationDrafts: withoutDrafts(state.conversationDrafts, openIds),
      };
    });
  };
  const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
    projects: [],
    initialization: { status: 'loading' },
    setProjects: (update) => {
      const projects = typeof update === 'function' ? update(get().projects) : update;
      reconcile(projects);
      set({ projects });
    },
    restoreWorkspace: (projects) => {
      reconcile(projects);
      set({ projects, initialization: { status: 'ready' } });
    },
    failWorkspaceRestore: (message) =>
      set((state) =>
        state.initialization.status === 'loading'
          ? { initialization: { status: 'error', message } }
          : state,
      ),
  }));
  const useWorkbenchStore = create<WorkbenchState>((set, get) => ({
    ...readSession(storageKey),
    transitionError: null,
    selectPage: (pageId) =>
      set((state) => {
        const location = pageLocation(useWorkspaceStore.getState().projects, pageId);
        if (!location) return state;
        const openPages = state.openPages.some((tab) => tab.id === pageId)
          ? state.openPages
          : [
              ...state.openPages,
              {
                ...location.page,
                projectId: location.project.id,
                mode: 'chat' as const,
                status: null,
              },
            ];
        return { activeTabId: pageId, openPages };
      }),
    closePage: (pageId) =>
      set((state) => {
        const index = state.openPages.findIndex((tab) => tab.id === pageId);
        if (index < 0) return state;
        const openPages = state.openPages.filter((tab) => tab.id !== pageId);
        const { [pageId]: _removed, ...conversationDrafts } = state.conversationDrafts;
        void _removed;
        return {
          openPages,
          conversationDrafts,
          activeTabId:
            state.activeTabId === pageId
              ? (openPages[Math.min(index, openPages.length - 1)]?.id ?? null)
              : state.activeTabId,
        };
      }),
    changePageMode: async (pageId, mode) => {
      const target = get().openPages.find((tab) => tab.id === pageId);
      if (!target || target.type === 'project' || target.mode === mode) return;
      await runWorkspaceTransition(
        pageId,
        () =>
          set((state) => {
            const current = state.openPages.find((tab) => tab.id === pageId);
            if (!current || current.projectId !== target.projectId) return state;
            return {
              openPages: state.openPages.map((tab) => (tab === current ? { ...tab, mode } : tab)),
            };
          }),
        mode === 'preview',
      );
    },
    setPageStatus: (pageId, status) =>
      set((state) => {
        const tab = state.openPages.find((item) => item.id === pageId);
        if (!tab || tab.status === status) return state;
        return {
          openPages: state.openPages.map((item) =>
            item.id === pageId ? { ...item, status } : item,
          ),
        };
      }),
    setConversationDraft: (pageId, conversationId, draft) =>
      set((state) => {
        const drafts = { ...state.conversationDrafts[pageId] };
        const key = conversationId ?? '';
        if (draft) drafts[key] = draft;
        else delete drafts[key];
        return { conversationDrafts: { ...state.conversationDrafts, [pageId]: drafts } };
      }),
    settleConversationDraft: (pageId, sourceConversationId, conversationId, submittedText) =>
      set((state) => {
        const existing = state.conversationDrafts[pageId];
        if (!existing) return state;
        const key = sourceConversationId ?? '';
        const draft = existing[key];
        if (draft === undefined) return state;
        const sent = submittedText !== undefined && draft.trim() === submittedText;
        // A project retry can settle after the user has composed a different new task.
        if (!sent && (sourceConversationId !== null || pageId.startsWith('project:'))) return state;
        const drafts = { ...existing };
        delete drafts[key];
        if (!sent && !drafts[conversationId]) drafts[conversationId] = draft;
        return { conversationDrafts: { ...state.conversationDrafts, [pageId]: drafts } };
      }),
  }));

  useWorkbenchStore.subscribe((state, previous) => {
    if (state.openPages !== previous.openPages) {
      const openIds = new Set(state.openPages.map((tab) => tab.id));
      for (const pageId of editorRefs.keys()) {
        if (!openIds.has(pageId)) editorRefs.delete(pageId);
      }
    }
    if (
      state.openPages === previous.openPages &&
      state.activeTabId === previous.activeTabId &&
      state.conversationDrafts === previous.conversationDrafts
    )
      return;
    try {
      const session: WorkspaceSession = {
        activeTabId: state.activeTabId,
        openPages: state.openPages.map((tab) => ({ ...tab, status: null })),
        conversationDrafts: state.conversationDrafts,
      };
      sessionStorage.setItem(storageKey, JSON.stringify(session));
    } catch {
      // Keep navigation usable when session storage is unavailable.
    }
  });

  return {
    useWorkspaceStore,
    useWorkbenchStore,
    editorRefForPage,
    flushEditor,
    runWorkspaceTransition,
    clearWorkspaceSession,
    projectConversationKey,
  };
};
