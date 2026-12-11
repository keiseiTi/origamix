import { toast } from '@/lib/workbench-toast';
import type { AgentUsageScope } from '@origamix/shared';
import { WebSessionNotice } from '@/components/web-session-notice';
import { watchBackendConnection } from '@/services/request';
import { Toaster, TooltipProvider } from '@origamix/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  SidebarNavigation,
  type SidebarNavigationHandle,
} from '@/components/sidebar/sidebar-navigation';
import { CreateProjectModal } from '@/components/sidebar/mod/create-project-modal';
import { SettingsModal, type SettingsSection } from '@/components/settings';
import { Workspace } from '@/components/workspace';
import { useAppPreferences } from '@/hooks/use-app-preferences';
import { useGlobalShortcuts } from '@/hooks/use-global-shortcuts';
import { useWorkspacePageController } from '@/hooks/use-workspace-page-controller';
import { AppLayout } from '@/components/app-layout';

const App = (): React.JSX.Element => {
  const sidebarRef = useRef<SidebarNavigationHandle>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('profile');
  const [usageScope, setUsageScope] = useState<AgentUsageScope>();
  const [isHomeProjectModalOpen, setIsHomeProjectModalOpen] = useState(false);

  useAppPreferences();
  useEffect(() => watchBackendConnection(), []);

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
        <WebSessionNotice />
        <AppLayout
          sidebar={
            <SidebarNavigation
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
          isOpen={isSettingsOpen}
          initialSection={settingsSection}
          usageScope={usageScope}
          onClose={closeSettings}
        />

        <CreateProjectModal
          isOpen={isHomeProjectModalOpen}
          onClose={() => setIsHomeProjectModalOpen(false)}
        />
      </TooltipProvider>
    </Toaster>
  );
};

export default App;
