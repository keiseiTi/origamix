import type { AgentUsageScope } from '@origamix/shared';
import { SettingsPanel } from '@/features/project-settings/settings-panel';
import { editorRefForPage, useWorkspaceStore } from '@/store/workspace';
import { EmptyWorkspace } from './empty-workspace';
import { PageSession } from './page-session';
import { useMountedPages } from './hooks/use-mounted-pages';

export interface WorkspaceContentProps {
  onConfigureModel: () => void;
  onOpenUsage: (scope: AgentUsageScope) => void;
  onCreateProject: () => void;
  onSelectPage: (
    pageId: string,
    destination?: import('@/hooks/project-page-task').PageDestination,
  ) => void;
}

export const WorkspaceContent = ({
  onConfigureModel,
  onOpenUsage,
  onCreateProject,
  onSelectPage,
}: WorkspaceContentProps): React.JSX.Element => {
  const selectedPageId = useWorkspaceStore((state) => state.activeTabId);
  const tabs = useWorkspaceStore((state) => state.openPages);
  const mountedPageIds = useMountedPages();

  if (!selectedPageId || mountedPageIds.length === 0)
    return <EmptyWorkspace onCreateProject={onCreateProject} />;

  return (
    <div className='flex min-h-0 min-w-0 flex-1'>
      {mountedPageIds.map((pageId) => {
        const active = pageId === selectedPageId;
        const tab = tabs.find((tab) => tab.id === pageId);
        const isProjectTab = tab?.type === 'project';
        return (
          <div
            key={pageId}
            className={active ? 'flex min-h-0 min-w-0 flex-1' : 'hidden'}
            aria-hidden={!active}
            inert={active ? undefined : true}
          >
            {isProjectTab ? (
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
