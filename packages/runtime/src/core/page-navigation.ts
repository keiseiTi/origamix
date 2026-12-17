import type { PageNavigationMetadata } from '@origamix/shared';
import type { RuntimeEngine } from './types';

export interface PageNavigation {
  navigate: (pageId: string) => void;
}

export const createPageNavigation = (
  pages: PageNavigationMetadata['pages'],
  onNavigate: PageNavigation['navigate'],
): PageNavigation => ({
  navigate: (pageId) => {
    if (!pages.some((page) => page.pageId === pageId)) throw new Error('目标页面不属于当前项目');
    onNavigate(pageId);
  },
});

const engines = new WeakMap<RuntimeEngine, PageNavigation>();

export const bindPageNavigation = (engine: RuntimeEngine, navigation: PageNavigation | null) => {
  if (navigation) engines.set(engine, navigation);
  else engines.delete(engine);
};

export const navigateEnginePage = (engine: RuntimeEngine, pageId: string) => {
  const navigation = engines.get(engine);
  if (!navigation) throw new Error('页面跳转需要项目路由上下文，请在生成项目中运行');
  navigation.navigate(pageId);
};
