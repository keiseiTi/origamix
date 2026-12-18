import { createContext, useContext, useSyncExternalStore, useCallback } from 'react';
import type { OrigamixApp } from '../core/app/create-app';

export const AppContext = createContext<OrigamixApp | undefined>(undefined);

export const OrigamixAppProvider = ({
  app,
  children,
}: {
  app: OrigamixApp;
  children: React.ReactNode;
}) => <AppContext.Provider value={app}>{children}</AppContext.Provider>;

export const useOrigamixApp = () => {
  const app = useContext(AppContext);
  if (!app) throw new Error('缺少 OrigamixAppProvider');
  return app;
};

export const useAppVariable = (name: string) => {
  const { store } = useOrigamixApp();
  const subscribe = useCallback(
    (notify: () => void) => store.subscribe(name, notify),
    [store, name],
  );
  const read = () => store.get(name);
  return useSyncExternalStore(subscribe, read, read);
};
