import { errorMessage } from '@/lib/error-message';
import { useWorkbench } from '@/store/workbench';
import { useBackendServices } from '@/services/context';
import { useErrorToast } from '@/hooks/use-error-toast';
import { useState, useEffect } from 'react';

import { Link } from 'react-router';
import { Folder, File, LogIn, Plus, Cable, Braces } from 'lucide-react';

import { Button } from '@origamix/ui';
import { projectTabId, type ProjectItem } from '@/store/workspace';
import { SidebarActionMenu } from './action-menu';
import type { LifecycleTarget } from '../dialogs/lifecycle-modal';

interface ProjectNavigationProps {
  onDuplicatePage: (projectId: string, pageId: string) => void;
  onCreatePage: (projectId: string) => void;
  onSelectPage: (pageId: string) => void;
  onLifecycle: (target: LifecycleTarget) => void;
  onOpenApi: (project: ProjectItem) => void;
  onExport?: (project: ProjectItem) => void;
}

const ProjectNavigationRow = ({
  project,
  activePageId,
  onCreatePage,
  onDuplicatePage,
  onSelectPage,
  onLifecycle,
  onOpenApi,
  onExport,
}: ProjectNavigationProps & {
  project: ProjectItem;
  activePageId: string | null;
}): React.JSX.Element => {
  const { useWorkspaceStore, workspace } = useWorkbench();
  const permission = workspace.permissions?.project(project.id);
  const editable = permission?.edit ?? true;
  const { projectsService } = useBackendServices();
  const nameColor = project.manifestMissing ? ' text-red-700 dark:text-red-400' : '';
  const [metadataError, setMetadataError] = useState<string>();
  const [metadataAttempt, setMetadataAttempt] = useState(0);
  useEffect(() => {
    if (project.manifestMissing || project.runtime !== undefined) return;
    let current = true;
    void projectsService
      .navigation(project.id)
      .then((state) => {
        if (!current) return;
        const store = useWorkspaceStore.getState();
        store.setProjects((projects) =>
          projects.map((item) =>
            item.id === project.id
              ? {
                  ...item,
                  runtime: state.runtime,
                  layoutEnabled: state.layoutEnabled,
                  loginPageId: state.loginPageId,
                }
              : item,
          ),
        );
        setMetadataError(undefined);
      })
      .catch((reason: unknown) => {
        if (current) setMetadataError(errorMessage(reason, '无法读取项目配置'));
      });
    return () => {
      current = false;
    };
  }, [
    project.id,
    project.manifestMissing,
    project.runtime,
    metadataAttempt,
    projectsService,
    useWorkspaceStore,
  ]);

  useErrorToast(project.manifestMissing ? undefined : metadataError);

  return (
    <section className='mb-1'>
      <div className='group flex h-8.5 items-center gap-2 rounded-lg px-2 text-zinc-700 hover:bg-white dark:text-zinc-300 dark:hover:bg-zinc-900'>
        {project.runtime === 'external' ? (
          <>
            <Folder size={14} />
            <span className={`min-w-0 flex-1 truncate${nameColor}`}>{project.name}</span>
          </>
        ) : (
          <Button
            variant='ghost'
            aria-current={activePageId === projectTabId(project.id) ? 'page' : undefined}
            className='h-full min-w-0 flex-1 justify-start gap-2 px-0 text-inherit aria-[current=page]:font-semibold'
            onClick={() => onSelectPage(projectTabId(project.id))}
          >
            <Folder size={14} />
            <span className={`truncate${nameColor}`}>{project.name}</span>
          </Button>
        )}
        {permission && <span className='text-xs text-zinc-500'>{permission.label}</span>}
        {editable && (
          <div>
            <SidebarActionMenu
              label={`${project.name} 项目操作`}
              onExport={onExport && (() => onExport(project))}
              onRename={() =>
                onLifecycle({ kind: 'rename-project', id: project.id, name: project.name })
              }
              onDelete={
                permission?.delete === false
                  ? undefined
                  : () =>
                      onLifecycle({ kind: 'delete-project', id: project.id, name: project.name })
              }
            />
            <Button
              size='icon-xs'
              variant='ghost'
              className='h-6 min-h-6 w-6 min-w-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-zinc-200 dark:hover:bg-zinc-800'
              onClick={() => onCreatePage(project.id)}
              aria-label={`在 ${project.name} 中新建页面`}
            >
              <Plus size={14} />
            </Button>
          </div>
        )}
      </div>
      {metadataError && !project.manifestMissing && (
        <div className='px-3 py-1 text-xs text-destructive'>
          <Button
            size='sm'
            variant='ghost'
            onClick={() => setMetadataAttempt((value) => value + 1)}
          >
            重试读取
          </Button>
        </div>
      )}
      {project.runtime === 'origamix' && !project.manifestMissing && (
        <>
          <Button
            variant='ghost'
            className='ml-2.5 h-8 justify-start gap-2 text-muted-foreground'
            nativeButton={false}
            render={<Link to={'/api-center?project=' + encodeURIComponent(project.id)} />}
            aria-label={project.name + ' 项目接口'}
          >
            <Cable size={14} />
            项目接口
          </Button>
          <Button
            variant='ghost'
            className='ml-2.5 h-8 justify-start gap-2 text-muted-foreground'
            aria-label={project.name + ' 接口调试'}
            onClick={() => onOpenApi(project)}
          >
            <Braces size={14} /> 接口调试
          </Button>
        </>
      )}
      {project.pages.map((page) => {
        const isLoginPage = page.id === project.loginPageId;
        const Icon = isLoginPage ? LogIn : File;
        const pageType = isLoginPage ? '登录页' : '普通页面';
        return (
          <div
            key={page.id}
            className={`group ml-2.5 flex h-8.5 items-center rounded-lg pr-1 transition-colors ${
              activePageId === page.id
                ? 'bg-zinc-200 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100'
                : 'text-zinc-500 hover:bg-white hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            <Button
              variant='ghost'
              onClick={() => onSelectPage(page.id)}
              className='h-full min-w-0 flex-1 justify-start gap-2 bg-transparent px-4 text-left text-inherit hover:bg-transparent'
            >
              <span title={pageType}>
                <Icon size={13} aria-label={pageType} />
              </span>
              <span className={`truncate${nameColor}`}>{page.name}</span>
            </Button>
            {editable && (
              <SidebarActionMenu
                label={`${page.name} 页面操作`}
                onDuplicate={() => onDuplicatePage(project.id, page.id)}
                onRename={() =>
                  onLifecycle({
                    kind: 'rename-page',
                    projectId: project.id,
                    id: page.id,
                    name: page.name,
                  })
                }
                onDelete={() =>
                  onLifecycle({
                    kind: 'delete-page',
                    projectId: project.id,
                    id: page.id,
                    name: page.name,
                  })
                }
              />
            )}
          </div>
        );
      })}
    </section>
  );
};

export const ProjectNavigation = ({
  onCreatePage,
  onDuplicatePage,
  onSelectPage,
  onLifecycle,
  onOpenApi,
  onExport,
}: ProjectNavigationProps): React.JSX.Element => {
  const { useWorkspaceStore, useWorkbenchStore } = useWorkbench();
  const projects = useWorkspaceStore((state) => state.projects);
  const activePageId = useWorkbenchStore((state) => state.activeTabId);
  return (
    <nav className='min-h-0 flex-1 overflow-auto'>
      {projects.map((project) => (
        <ProjectNavigationRow
          key={project.id}
          project={project}
          activePageId={activePageId}
          onCreatePage={onCreatePage}
          onDuplicatePage={onDuplicatePage}
          onSelectPage={onSelectPage}
          onLifecycle={onLifecycle}
          onOpenApi={onOpenApi}
          onExport={onExport}
        />
      ))}
    </nav>
  );
};
