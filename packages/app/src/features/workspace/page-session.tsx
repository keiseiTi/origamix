import { useWorkbench } from '@/store/workbench';
import type { AgentUsageScope } from '@origamix/shared';
import { PageUsage } from '@/features/usage/page-usage';

import { useErrorToast } from '@/hooks/use-error-toast';
import { useEffect, useImperativeHandle, useState, type RefObject } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePreferencesStore } from '@/store/preferences';
import { type PageItem } from '@/store/workspace';
import { ChatWorkspace } from '@/features/page-agent';
import { isRunActive } from '@/features/page-agent/agent-chat-state';
import { PageEditor } from '@/features/editor';
import { AgentChatToolbar } from './agent-chat-toolbar';
import { WorkspaceToolbar } from './workspace-toolbar';
import { usePageSession } from './hooks/use-page-session';
import { PagePreviewFrame } from '../preview/page-preview-frame';

export interface PageSessionProps {
  active?: boolean;
  pageId: string;
  editorRef: RefObject<{ flush: () => Promise<void> } | null>;
  onOpenUsage?: (scope: AgentUsageScope) => void;
  onConfigureModel?: () => void;
}

export const PageSession = ({
  active = true,
  pageId,
  editorRef,
  onConfigureModel,
  onOpenUsage,
}: PageSessionProps): React.JSX.Element => {
  const { useWorkspaceStore, useWorkbenchStore } = useWorkbench();
  const owner = useWorkbenchStore(
    (state) => state.openPages.find((tab) => tab.id === pageId)?.projectId,
  );
  const { page, project } = useWorkspaceStore(
    useShallow((state) => {
      const project = state.projects.find((item) => item.id === owner);
      return {
        project,
        page: project?.pages.find((item) => item.id === pageId),
      };
    }),
  );
  if (!page || !project) throw new Error(`页面 ${pageId} 不在当前工作区中`);

  return (
    <PageSessionContent
      active={active}
      page={page}
      projectId={project.id}
      projectName={project.name}
      editorRef={editorRef}
      onConfigureModel={onConfigureModel}
      onOpenUsage={onOpenUsage}
    />
  );
};

const PageSessionContent = ({
  active = true,
  page,
  projectId,
  projectName,
  editorRef,
  onConfigureModel,
  onOpenUsage,
}: Omit<PageSessionProps, 'pageId'> & {
  page: PageItem;
  projectId: string;
  projectName: string;
}): React.JSX.Element => {
  const { workspace, useWorkbenchStore, capabilities: projectCapabilities } = useWorkbench();
  const exportsZip = projectCapabilities.delivery === 'zip';
  const mode = useWorkbenchStore(
    (state) => state.openPages.find((tab) => tab.id === page.id)?.mode ?? 'chat',
  );
  const theme = usePreferencesStore((state) => state.theme);
  const [interactionError, setInteractionError] = useState<Error | null>(null);
  useErrorToast(active && mode === 'edit' ? interactionError?.message : undefined);
  const [clarificationHighlight, setClarificationHighlight] = useState<string | null>(null);

  const { working, materials, pageApply, agent, capabilities, externalWorkingChange } =
    usePageSession({
      projectId,
      pageId: page.id,
      exportsZip,
      active,
      editing: active && mode === 'edit',
    });
  const draft = useWorkbenchStore(
    (state) => state.conversationDrafts[page.id]?.[agent.conversationId ?? ''] ?? '',
  );
  const { readLocalDraft } = working;
  useEffect(
    () =>
      workspace.watchPageDraft?.(projectId, page.id, () => {
        const local = readLocalDraft();
        const messages = useWorkbenchStore.getState().conversationDrafts[page.id];
        if (!local && !Object.values(messages ?? {}).some(Boolean)) return null;
        return JSON.stringify({ schema: local ?? undefined, messages }, null, 2);
      }),
    [workspace, projectId, page.id, readLocalDraft, useWorkbenchStore],
  );
  const setConversationDraft = useWorkbenchStore((state) => state.setConversationDraft);
  const selectConversation = (id: string | null) => {
    if (!agent.selectConversation(id)) return false;
    setClarificationHighlight(null);
    return true;
  };

  const [viewportWidth, setViewportWidth] = useState(1440);
  const setPageStatus = useWorkbenchStore((state) => state.setPageStatus);
  useImperativeHandle(editorRef, () => ({ flush: working.flush }), [working.flush]);

  useEffect(() => {
    const status = pageApply.applyStatus;
    if (
      status === 'in_sync' ||
      status === 'draft_unsaved' ||
      status === 'saved_pending_apply' ||
      status === 'external_change'
    ) {
      setPageStatus(page.id, status);
    } else {
      setPageStatus(page.id, null);
    }
  }, [pageApply.applyStatus, page.id, setPageStatus]);

  const toolbarProps = {
    active: active,
    canPreview: true,
    projectName: projectName ?? '未命名项目',
    pageName: page.name,
    projectId: projectId,
    pageId: page.id,
    onSaveVersion: pageApply.saveVersion,
    onRefreshState: pageApply.refreshApplyState,
    onApply: pageApply.applyPage,
    onReloadFromProject: pageApply.reloadFromProject,
    onRestoreRevision: pageApply.restoreRevision,
    applyStatus: pageApply.applyStatus,
    canApply: capabilities.canApply,
    exportsZip,
    canSaveVersion: capabilities.canSaveVersion,
    canReload: capabilities.canReload,
    canRestore: capabilities.canEdit,
  };

  return (
    <section className='relative flex min-w-0 flex-1 flex-col bg-white dark:bg-zinc-950'>
      {agent.collaboratorActive && (
        <p role='status' className='border-b border-border px-3 py-2 text-sm text-muted-foreground'>
          其他成员正在用 AI 修改此页，完成后会同步最新版本。
        </p>
      )}
      <div className={mode === 'chat' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
        <AgentChatToolbar
          {...toolbarProps}
          agent={{ ...agent, selectConversation }}
          active={active && mode === 'chat'}
        />
        <ChatWorkspace
          projectId={projectId}
          onUndo={pageApply.undoAgentChange}
          pageId={page.id}
          pageName={page.name}
          draft={draft}
          onDraftChange={(value) => setConversationDraft(page.id, agent.conversationId, value)}
          session={agent}
          applyStatus={pageApply.applyStatus}
          onConfigureModel={onConfigureModel}
          onClarificationHover={setClarificationHighlight}
          composerFooter={
            active &&
            mode === 'chat' &&
            onOpenUsage && (
              <PageUsage
                key={`${projectId}:${page.id}`}
                projectId={projectId}
                pageId={page.id}
                runId={agent.state.run?.runId}
                runStatus={
                  isRunActive(agent.state.stage) ? 'active' : (agent.state.stage ?? undefined)
                }
                onOpenUsage={onOpenUsage}
              />
            )
          }
        />
      </div>
      <div className={mode === 'edit' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
        <PageEditor
          visible={active && mode === 'edit'}
          working={working}
          materials={materials}
          viewportWidth={viewportWidth}
          toolbar={
            <WorkspaceToolbar
              {...toolbarProps}
              active={active && mode === 'edit'}
              viewportWidth={viewportWidth}
              onViewportWidthChange={setViewportWidth}
            />
          }
          projectId={projectId}
          pageId={page.id}
          readOnly={!capabilities.canEdit}
          readOnlyMessage={
            capabilities.agentChecking
              ? '正在确认页面运行状态，请稍候'
              : 'AI 正在修改，编辑暂时锁定'
          }
          targetSelection={{
            candidates: agent.clarificationExpired
              ? []
              : (agent.state.run?.clarification?.candidates ?? []),
            highlightedElementId: clarificationHighlight,
            disabled: agent.clarificationExpired || !agent.canSend,
            onSelect: (elementId) =>
              void agent.selectClarification(elementId).catch(setInteractionError),
          }}
        />
      </div>
      <div className={mode === 'preview' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
        <PagePreviewFrame
          active={active && mode === 'preview'}
          projectId={projectId}
          pageId={page.id}
          pageName={page.name}
          externalWorkingChange={externalWorkingChange}
          theme={theme}
          repairAgent={{
            activity: agent.activity,
            run: agent.state.run,
            messages: agent.state.messages,
            submit: agent.repair,
          }}
        />
      </div>
    </section>
  );
};
