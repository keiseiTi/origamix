import { WorkspaceScope } from '@/store/workbench-provider';
import { useWorkspaceNavigation } from '@/store/workspace-navigation';
import { useWorkspacePageController } from './hooks/use-workspace-page-controller';
import { useWorkbench } from '@/store/workbench';
import { useErrorToast } from '@/hooks/use-error-toast';

import { WorkspaceContent, type WorkspaceContentProps } from './workspace-content';
import { PageTabs } from './page-tabs';

interface WorkspaceProps extends WorkspaceContentProps {
  onClosePage: (pageId: string) => void;
}

export const Workspace = ({
  onSelectPage,
  onClosePage,
  ...contentProps
}: WorkspaceProps): React.JSX.Element => {
  const { useWorkspaceStore, useWorkbenchStore } = useWorkbench();
  const navigation = useWorkspaceNavigation();
  const ready = useWorkspaceStore((state) => state.initialization.status === 'ready');
  const transitionError = useWorkbenchStore((state) => state.transitionError);

  useErrorToast(transitionError && `操作未完成：${transitionError}。编辑内容已保留，请重试。`);

  return (
    <section
      aria-label='工作区'
      className={ready ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}
    >
      <header className='flex shrink-0 flex-col'>
        <PageTabs onSelect={onSelectPage} onClose={onClosePage} />
      </header>
      <div className='relative flex min-h-0 min-w-0 flex-1'>
        {navigation?.entries.map((entry) => (
          <WorkspaceScope key={entry.workbench.instanceId} entry={entry}>
            <RetainedContent {...contentProps} visible={entry === navigation.active} />
          </WorkspaceScope>
        ))}
      </div>
    </section>
  );
};

export type { WorkspaceMode } from './page-toolbar';

const RetainedContent = ({
  visible,
  ...props
}: Omit<WorkspaceContentProps, 'onSelectPage'> & { visible: boolean }) => {
  const { useWorkspaceStore } = useWorkbench();
  const ready = useWorkspaceStore((state) => state.initialization.status === 'ready');
  const { selectPage } = useWorkspacePageController({ onPageSelected: () => undefined });
  if (!ready) return null;
  return (
    <div className={visible ? 'flex min-h-0 min-w-0 flex-1' : 'hidden'} inert={!visible}>
      <WorkspaceContent {...props} visible={visible} onSelectPage={selectPage} />
    </div>
  );
};
