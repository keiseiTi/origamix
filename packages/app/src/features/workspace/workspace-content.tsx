import type { PageDestination } from '@/hooks/project-page-task';
import { usePreferencesStore } from '@/store/preferences';
import { PagePreviewFrame } from '../preview/page-preview-frame';
import { useWorkbench } from '@/store/workbench';
import type { AgentUsageScope } from '@origamix/shared';
import { SettingsPanel } from '@/features/project-settings/settings-panel';

import { EmptyWorkspace } from './empty-workspace';
import { PageSession } from './page-session';
import { useMountedPages } from './hooks/use-mounted-pages';

export interface WorkspaceContentProps {
  onConfigureModel: () => void;
  onOpenUsage: (scope: AgentUsageScope) => void;
  onCreateProject: () => void;
  onSelectPage: (pageId: string, destination?: PageDestination) => void;
}

export const WorkspaceContent = ({
  visible = true,
  onConfigureModel,
  onOpenUsage,
  onCreateProject,
  onSelectPage,
}: WorkspaceContentProps & { visible?: boolean }): React.JSX.Element => {
  const { useWorkbenchStore, editorRefForPage, workspace } = useWorkbench();
  const theme = usePreferencesStore((state) => state.theme);
  const selectedPageId = useWorkbenchStore((state) => state.activeTabId);
  const tabs = useWorkbenchStore((state) => state.openPages);
  const mountedPageIds = useMountedPages();

  if (!selectedPageId || mountedPageIds.length === 0)
    return <EmptyWorkspace onCreateProject={onCreateProject} />;

  return (
    <div className='flex min-h-0 min-w-0 flex-1'>
      {mountedPageIds.map((pageId) => {
        const active = visible && pageId === selectedPageId;
        const tab = tabs.find((tab) => tab.id === pageId);
        const isProjectTab = tab?.type === 'project';
        if (tab && workspace.permissions?.project(tab.projectId).edit === false) {
          if (!active) return null;
          return isProjectTab ? (
            <div key={pageId} className='m-auto text-sm'>
              此项目为只读，请从侧栏选择页面预览。
            </div>
          ) : (
            <PagePreviewFrame
              key={pageId}
              readOnly
              active
              projectId={tab.projectId}
              pageId={pageId}
              pageName={tab.name}
              externalWorkingChange={null}
              theme={theme}
            />
          );
        }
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
