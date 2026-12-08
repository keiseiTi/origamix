import type { AgentUsageScope } from '@origamix/shared';
import { SettingsPanel } from '@/components/project-settings/settings-panel';
import { WorkspaceRecoveryView } from './workspace-recovery-view';
import { editorRefForPage, useWorkspaceStore } from '@/store/workspace';
import { EmptyWorkspace } from './empty-workspace';
import { PageSession } from './page-session';
import { useMountedPages } from './hooks/use-mounted-pages';

export interface WorkspaceContentProps {
  onConfigureModel: () => void;
  onOpenUsage: (scope: AgentUsageScope) => void;
  onCreateProject: () => void;
  onSelectPage: (pageId: string) => void;
}

export const WorkspaceContent = ({
  onConfigureModel,
  onOpenUsage,
  onCreateProject,
  onSelectPage,
}: WorkspaceContentProps): React.JSX.Element => {
  const workspaceReady = useWorkspaceStore((state) => state.workspaceReady);
  const selectedPageId = useWorkspaceStore((state) => state.activeTabId);
  const tabs = useWorkspaceStore((state) => state.openPages);
  const mountedPageIds = useMountedPages();

  if (!workspaceReady) return <WorkspaceRecoveryView />;

  if (!selectedPageId || mountedPageIds.length === 0)
    return <EmptyWorkspace onCreateProject={onCreateProject} />;

  return (
    <div className='relative flex min-h-0 flex-1'>
      {mountedPageIds.map((pageId) => {
        const active = pageId === selectedPageId;
        const tab = tabs.find((tab) => tab.id === pageId);
        const isProjectSettings = tab?.type === 'project';
        const visibility = active
          ? 'visible flex'
          : isProjectSettings
            ? 'hidden'
            : 'invisible pointer-events-none flex';
        return (
          <div
            key={pageId}
            className={`absolute inset-0 min-h-0 ${visibility}`}
            aria-hidden={!active}
            inert={active ? undefined : true}
          >
            {isProjectSettings ? (
              <SettingsPanel
                active={active}
                projectId={tab.projectId}
                onConfigureModel={onConfigureModel}
                onSelectPage={onSelectPage}
              />
            ) : (
              <PageSession
                active={active}
                pageId={pageId}
                editorRef={editorRefForPage(pageId)}
                onConfigureModel={onConfigureModel}
                onOpenUsage={onOpenUsage}
              />
            )}
          </div>
        );
      })}
    </div>
  );
};
