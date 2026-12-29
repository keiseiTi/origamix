import { ApiCenter } from '@/features/api-center';
import { Link } from 'react-router';
import { Boxes } from 'lucide-react';
import { WorkspaceSwitcher } from '@/features/workspace/workspace-switcher';
import { useWorkbench } from '@/store/workbench';
import { useBackendServices } from '@/services/context';
import { useErrorToast } from '@/hooks/use-error-toast';
import { isMacDesktop } from '@/lib/workbench-host';
import { ProjectExportDialog } from '../dialogs/project-export-dialog';
import { EditProjectModal } from '../dialogs/edit-project-modal';
import { Button } from '@origamix/ui';
import { FolderOpen, FolderPlus, LogOut, Settings, User } from 'lucide-react';
import { useState } from 'react';
import { PageFormModal } from '../dialogs/page-form-modal';
import { CreateProjectModal } from '../dialogs/create-project-modal';
import { OpenProjectModal } from '../dialogs/open-project-modal';
import { LifecycleModal, type LifecycleTarget } from '../dialogs/lifecycle-modal';
import { ProjectNavigation } from './project-navigation';
import { usePreferencesStore } from '@/store/preferences';
import { type PageItem, type ProjectItem } from '@/store/workspace';
import { isProductionWeb } from '@/services/web-session';
import { useProjectActions } from '@/features/project/use-project-actions';
import { useAppExtensions } from '@/extensions';

const macDesktop = isMacDesktop();

interface SidebarProps {
  onPin: () => void;
  onTemporaryClose: () => void;
  onOpenSettings: () => void;
  flushEditor: () => Promise<void>;
  onPageCreated: (projectId: string, page: PageItem) => void;
  onSelectPage: (pageId: string) => void;
}

export const Sidebar = ({
  onPin,
  onTemporaryClose,
  onOpenSettings,
  flushEditor,
  onPageCreated,
  onSelectPage,
}: SidebarProps): React.JSX.Element => {
  const { clearWorkspaceSession, capabilities } = useWorkbench();
  const {
    sidebarHeader: Header,
    sidebarNavigation: Navigation,
    sidebarFooter: Footer,
  } = useAppExtensions().slots ?? {};
  const {
    client: { webSession },
  } = useBackendServices();
  const isTemporary = usePreferencesStore((state) => state.sidebarCollapsed);
  const { canOpen, canCreate: canCreateProject, delivery } = capabilities;
  const exportsZip = delivery === 'zip';

  const userProfile = usePreferencesStore((state) => state.userProfile);
  const [apiProject, setApiProject] = useState<ProjectItem | null>(null);
  const [exportProject, setExportProject] = useState<ProjectItem | null>(null);
  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
  const [pageForm, setPageForm] = useState<{ projectId: string; page?: PageItem } | null>(null);
  const [lifecycleTarget, setLifecycleTarget] = useState<LifecycleTarget | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const projectActions = useProjectActions({
    flushEditor,
    onPageAdded: onPageCreated,
    onSelectPage,
    onError: setActionError,
  });

  const keepSidebarOpen = (): void => {
    if (isTemporary) onPin();
  };

  const openProjectModal = (): void => {
    keepSidebarOpen();
    setIsProjectModalOpen(true);
  };

  const openPageModal = (projectId: string): void => {
    keepSidebarOpen();
    setPageForm({ projectId });
  };

  const openSettingsModal = (): void => {
    keepSidebarOpen();
    onOpenSettings();
  };

  const signOut = async () => {
    if (!webSession) return;
    setIsSigningOut(true);
    setActionError(null);
    try {
      await flushEditor();
      await webSession.signOutWebSession();
      clearWorkspaceSession();
      window.location.replace('/auth/login');
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '退出登录失败，请重试');
      setIsSigningOut(false);
    }
  };

  useErrorToast(actionError);

  return (
    <>
      <aside
        id='project-sidebar'
        aria-label='项目侧边栏'
        className={`z-20 flex h-full w-60 shrink-0 flex-col border-r border-zinc-200 bg-zinc-50 px-2.5 pb-2.5 text-[13px] text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 ${
          isTemporary
            ? 'fixed inset-y-0 left-0 rounded-r-xl shadow-[8px_0_30px_rgb(0_0_0/0.14)] dark:shadow-[8px_0_30px_rgb(0_0_0/0.45)]'
            : 'relative'
        }`}
        onMouseLeave={() => isTemporary && onTemporaryClose()}
        onKeyDown={(event) => {
          if (isTemporary && event.key === 'Escape') onTemporaryClose();
        }}
      >
        <header
          className={`window-drag-region flex h-10 shrink-0 items-center gap-2 pr-1 ${
            macDesktop ? 'pl-19' : 'pl-1'
          }`}
        >
          <span aria-hidden='true' className='h-7 w-7 shrink-0' />
          <strong className='truncate text-[15px] leading-none font-semibold'>Origamix</strong>
        </header>
        <WorkspaceSwitcher />
        <Link
          className='flex h-9 items-center gap-2 rounded-md px-2.5 text-sm hover:bg-muted'
          to='/materials'
        >
          <Boxes size={15} />
          物料中心
        </Link>
        {Header && <Header />}

        <Button
          variant='ghost'
          className='mt-2 h-9 w-full justify-start gap-2 px-2.5 hover:bg-white dark:hover:bg-zinc-900'
          onClick={openProjectModal}
          disabled={!canCreateProject}
          aria-label={canCreateProject ? '新建项目' : '新建项目；当前空间无法创建项目'}
        >
          <FolderPlus size={15} />
          新建项目
        </Button>
        {!exportsZip && (
          <Button
            variant='ghost'
            className='mt-1 h-9 w-full justify-start gap-2 px-2.5 hover:bg-white dark:hover:bg-zinc-900'
            onClick={() => {
              keepSidebarOpen();
              setActionError(null);
              void projectActions
                .openProject()
                .catch((reason: unknown) =>
                  setActionError(reason instanceof Error ? reason.message : '项目打开失败'),
                );
            }}
            disabled={!canOpen}
            aria-label={canOpen ? '打开项目' : '打开项目；从左侧列表选择已有项目'}
          >
            <FolderOpen size={15} />
            打开项目
          </Button>
        )}
        <div className='mx-2 mt-4 mb-1.5 text-[11px] font-semibold tracking-[0.04em] text-zinc-500 uppercase dark:text-zinc-400'>
          项目
        </div>
        {Navigation && <Navigation />}
        <ProjectNavigation
          onOpenApi={(project) => {
            keepSidebarOpen();
            setApiProject(project);
          }}
          onCreatePage={openPageModal}
          onDuplicatePage={(projectId, pageId) => {
            void projectActions
              .duplicatePage(projectId, pageId)
              .catch((reason: unknown) =>
                setActionError(reason instanceof Error ? reason.message : '复制页面失败'),
              );
          }}
          onSelectPage={onSelectPage}
          onExport={(project) => {
            keepSidebarOpen();
            setExportProject(project);
          }}
          onLifecycle={(target) => {
            if (target.kind === 'rename-page') {
              keepSidebarOpen();
              setPageForm({
                projectId: target.projectId,
                page: { id: target.id, name: target.name, fileName: '' },
              });
            } else setLifecycleTarget(target);
          }}
        />
        {Footer && <Footer />}
        <div className='mt-auto flex items-center gap-1'>
          <Button
            variant='ghost'
            className='h-10 w-full justify-start gap-2.5 px-2 text-zinc-600 hover:bg-white hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-900 dark:hover:text-zinc-100'
            onClick={openSettingsModal}
          >
            <span
              className='grid h-7 w-7 shrink-0 place-items-center rounded-full text-white shadow-sm'
              style={{ backgroundColor: userProfile.iconBackground }}
            >
              <User size={17} />
            </span>
            <span className='min-w-0 flex-1 truncate text-left'>{userProfile.name}</span>
            <Settings size={14} className='text-zinc-400' />
          </Button>
          {webSession && isProductionWeb() && (
            <Button
              variant='ghost'
              size='icon'
              className='shrink-0'
              aria-label='退出登录'
              title='退出登录'
              disabled={isSigningOut}
              onClick={() => void signOut()}
            >
              <LogOut size={16} />
            </Button>
          )}
        </div>
      </aside>
      {apiProject && (
        <ApiCenter
          project={apiProject}
          flushEditor={flushEditor}
          onClose={() => setApiProject(null)}
        />
      )}
      {exportProject && (
        <ProjectExportDialog
          key={exportProject.id}
          exportsZip={exportsZip}
          projectId={exportProject.id}
          name={exportProject.name}
          onSelectPage={onSelectPage}
          flushEditor={flushEditor}
          onClose={() => setExportProject(null)}
        />
      )}
      {projectActions.pendingInitialization && (
        <OpenProjectModal
          key={projectActions.pendingInitialization.directoryGrantId}
          pendingInitialization={projectActions.pendingInitialization}
          initializing={projectActions.initializing}
          onCancel={() => projectActions.setPendingInitialization(null)}
          onInitialize={projectActions.initializePendingProject}
        />
      )}

      <CreateProjectModal
        isOpen={isProjectModalOpen}
        onSelectPage={onSelectPage}
        onClose={() => setIsProjectModalOpen(false)}
      />
      {pageForm && (
        <PageFormModal
          key={`${pageForm.projectId}:${pageForm.page?.id ?? 'new'}`}
          projectId={pageForm.projectId}
          page={pageForm.page}
          onClose={() => setPageForm(null)}
          onCreated={onPageCreated}
        />
      )}
      {lifecycleTarget?.kind === 'rename-project' ? (
        <EditProjectModal
          key={lifecycleTarget.id}
          projectId={lifecycleTarget.id}
          initialName={lifecycleTarget.name}
          onClose={() => setLifecycleTarget(null)}
        />
      ) : (
        <LifecycleModal
          key={lifecycleTarget ? `${lifecycleTarget.kind}:${lifecycleTarget.id}` : 'closed'}
          target={lifecycleTarget}
          onClose={() => setLifecycleTarget(null)}
          onConfirm={async (target, name) => {
            if (target.kind === 'rename-project')
              await projectActions.renameProject(target.id, name!);
            else if (target.kind === 'delete-project')
              await projectActions.deleteProject(target.id);
            else if (target.kind === 'rename-page')
              await projectActions.renamePage(target.projectId, target.id, name!);
            else await projectActions.deletePage(target.projectId, target.id);
          }}
        />
      )}
    </>
  );
};
