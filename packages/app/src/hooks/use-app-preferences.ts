import { useWorkbench } from '@/store/workbench';
import { useBackendServices } from '@/services/context';

import { useEffect } from 'react';
import { usePreferencesStore } from '@/store/preferences';

export const useAppPreferences = (): void => {
  const { useModelStatus } = useWorkbench();
  const { getModelSettings } = useBackendServices();
  const theme = usePreferencesStore((state) => state.theme);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    let active = true;
    window.api?.settings
      ?.getProfile?.()
      .then((profile) => {
        if (active) usePreferencesStore.getState().setUserProfile(profile);
      })
      .catch(() => undefined);

    getModelSettings()
      .then(({ settings }) => {
        if (active) useModelStatus.getState().setHasModelApiKey(settings.hasApiKey);
      })
      .catch(() => {
        if (active) useModelStatus.getState().setHasModelApiKey(undefined);
      });
    return () => {
      active = false;
    };
  }, [getModelSettings, useModelStatus]);
};
