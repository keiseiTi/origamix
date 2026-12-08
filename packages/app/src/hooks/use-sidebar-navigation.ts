import { useCallback, useEffect, useState } from 'react';
import { usePreferencesStore } from '@/store/preferences';

export const useSidebarNavigation = () => {
  const sidebarCollapsed = usePreferencesStore((state) => state.sidebarCollapsed);
  const [sidebarPeek, setSidebarPeek] = useState(false);
  const [sidebarPeekEnabled, setSidebarPeekEnabled] = useState(true);

  const closePeek = useCallback((): void => setSidebarPeek(false), []);
  const collapse = useCallback((): void => {
    usePreferencesStore.getState().setSidebarCollapsed(true);
    setSidebarPeek(false);
    setSidebarPeekEnabled(false);
  }, []);
  const pinOpen = useCallback((): void => {
    usePreferencesStore.getState().setSidebarCollapsed(false);
    setSidebarPeek(false);
    setSidebarPeekEnabled(true);
  }, []);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent): void => {
      if (
        !event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey ||
        event.code !== 'Backslash'
      )
        return;

      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;

      if (usePreferencesStore.getState().sidebarCollapsed) pinOpen();
      else collapse();
    };

    window.addEventListener('keydown', handleShortcut, { capture: true });
    return () => window.removeEventListener('keydown', handleShortcut, { capture: true });
  }, [collapse, pinOpen]);

  return {
    visible: !sidebarCollapsed || sidebarPeek,
    peek: sidebarPeek,
    closePeek,
    collapse,
    pinOpen,
    onToggleMouseEnter: (): void => {
      if (sidebarCollapsed && sidebarPeekEnabled) setSidebarPeek(true);
    },
    onToggleMouseLeave: (): void => {
      if (sidebarCollapsed) setSidebarPeekEnabled(true);
    },
  };
};
