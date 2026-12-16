// Origamix application shell 1.0.0
import { applicationAccess } from '@origamix/shared';
import { Suspense, useSyncExternalStore, useMemo, useCallback } from 'react';
import { Navigate, Outlet, useMatches, useNavigate, useHref } from 'react-router';
import { useOrigamixApp, PageNavigationProvider } from '@origamix/runtime';
import { projectConfig } from '../project/project-config';
import { projectPages } from '../project/project-pages';
import { ApplicationShell, RuntimeProvider } from '@origamix/materials/antd/layout';

const subscribeTheme = (notify: () => void) => {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
};

const readTheme = (): 'light' | 'dark' =>
  document.documentElement.classList.contains('dark') ? 'dark' : 'light';
const readServerTheme = (): 'light' | 'dark' => 'light';

const { shell, name, layoutEnabled, layoutVariant } = projectConfig;

const Application = (): React.JSX.Element => {
  const matches = useMatches(),
    navigate = useNavigate(),
    mode = useSyncExternalStore(subscribeTheme, readTheme, readServerTheme);
  const rootHref = useHref('/').replace(/\/?$/, '/');
  const pages = useMemo(
    () => projectPages.map((page) => ({ ...page, href: `${rootHref}${page.path.slice(1)}` })),
    [rootHref],
  );
  const matchedPageId = matches.at(-1)?.handle;
  const currentPageId = typeof matchedPageId === 'string' ? matchedPageId : '';
  const go = useCallback(
    (id: string) => {
      const page = pages.find((page) => page.pageId === id);
      if (page) void navigate(page.path);
    },
    [pages, navigate],
  );

  const { auth } = useOrigamixApp();
  const authenticated = useSyncExternalStore(
    auth.subscribe,
    auth.isAuthenticated,
    auth.isAuthenticated,
  );
  const access = applicationAccess(
    projectConfig.application?.auth,
    shell,
    currentPageId,
    authenticated,
  );
  if (access !== 'allow') {
    const target =
      access === 'login' ? shell.loginPageId : access === 'home' ? shell.homePageId : undefined;
    const page = pages.find((item) => item.pageId === target);
    return page ? (
      <Navigate to={page.path} replace />
    ) : (
      <main role='alert' className='p-8'>
        请在项目配置中指定不同的登录页和首页。
      </main>
    );
  }
  return (
    <RuntimeProvider mode={mode}>
      <div className='min-h-screen bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100'>
        <PageNavigationProvider pages={pages} onNavigate={go}>
          <ApplicationShell
            config={shell}
            title={name}
            enabled={layoutEnabled && !shell.standalonePageIds.includes(currentPageId)}
            variant={layoutVariant}
            pages={pages}
            currentPageId={currentPageId}
            onNavigate={go}
          >
            <Suspense
              fallback={
                <main role='status' className='p-8'>
                  正在加载页面…
                </main>
              }
            >
              <Outlet />
            </Suspense>
          </ApplicationShell>
        </PageNavigationProvider>
      </div>
    </RuntimeProvider>
  );
};
export default Application;
