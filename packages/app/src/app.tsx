import { useWorkbench } from '@/store/workbench';
import { toast } from '@/lib/workbench-toast';
import type { AgentUsageScope } from '@origamix/shared';
import { WebSessionNotice } from '@/components/web-session-notice';

import { Toaster, TooltipProvider } from '@origamix/ui';
import { useCallback, useRef, useState } from 'react';
import {
  SidebarNavigation,
  type SidebarNavigationHandle,
} from '@/features/project/sidebar/sidebar-navigation';
import { CreateProjectModal } from '@/features/project/dialogs/create-project-modal';
import { SettingsModal, type SettingsSection } from '@/features/settings';
import { Workspace } from '@/features/workspace';
import { useAppPreferences } from '@/hooks/use-app-preferences';
import { useGlobalShortcuts } from '@/hooks/use-global-shortcuts';
import { useWorkspacePageController } from '@/features/workspace/hooks/use-workspace-page-controller';
import { AppLayout } from '@/features/workspace/app-layout';

const App = ({ children }: { children?: React.ReactNode }): React.JSX.Element => {
  const { instanceId: key } = useWorkbench();
  const sidebarRef = useRef<SidebarNavigationHandle>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('profile');
  const [usageScope, setUsageScope] = useState<AgentUsageScope>();
  const [isHomeProjectModalOpen, setIsHomeProjectModalOpen] = useState(false);

  useAppPreferences();

  const pages = useWorkspacePageController({
    onPageSelected: () => sidebarRef.current?.closePeek(),
  });

  const openSettings = useCallback((): void => {
    sidebarRef.current?.closePeek();
    setUsageScope(undefined);
    setSettingsSection('profile');
    setIsSettingsOpen(true);
  }, []);

  const openModelSettings = (): void => {
    sidebarRef.current?.closePeek();
    setUsageScope(undefined);
    setSettingsSection('model');
    setIsSettingsOpen(true);
  };

  const openUsageSettings = (scope: AgentUsageScope): void => {
    sidebarRef.current?.closePeek();
    setUsageScope(scope);
    setSettingsSection('usage');
    setIsSettingsOpen(true);
  };

  const closeSettings = (): void => {
    setIsSettingsOpen(false);
  };

  useGlobalShortcuts(openSettings);

  return (
    <Toaster toastManager={toast}>
      <TooltipProvider>
        <WebSessionNotice key={'session:' + key} />
        {children}
        <AppLayout
          sidebar={
            <SidebarNavigation
              key={key}
              ref={sidebarRef}
              onOpenSettings={openSettings}
              flushEditor={pages.flushEditor}
              onPageCreated={pages.addPage}
              onSelectPage={pages.selectPage}
            />
          }
        >
          <Workspace
            onSelectPage={pages.selectPage}
            onClosePage={pages.closePage}
            onConfigureModel={openModelSettings}
            onOpenUsage={openUsageSettings}
            onCreateProject={() => setIsHomeProjectModalOpen(true)}
          />
        </AppLayout>

        <SettingsModal
          key={'settings:' + key}
          isOpen={isSettingsOpen}
          initialSection={settingsSection}
          usageScope={usageScope}
          onClose={closeSettings}
        />

        <CreateProjectModal
          key={'create:' + key}
          isOpen={isHomeProjectModalOpen}
          onSelectPage={pages.selectPage}
          onClose={() => setIsHomeProjectModalOpen(false)}
        />
      </TooltipProvider>
    </Toaster>
  );
};

export default App;
