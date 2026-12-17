import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { PageNavigationMetadata } from '@origamix/shared';
import { createPageNavigation, type PageNavigation } from '../core/page-navigation';

const Context = createContext<PageNavigation | null>(null);

export const PageNavigationProvider = ({
  pages,
  onNavigate,
  children,
}: PageNavigationMetadata & {
  onNavigate: (pageId: string) => void;
  children: ReactNode;
}) => {
  const navigation = useMemo(() => createPageNavigation(pages, onNavigate), [pages, onNavigate]);
  return <Context.Provider value={navigation}>{children}</Context.Provider>;
};

export const usePageNavigation = () => useContext(Context);
