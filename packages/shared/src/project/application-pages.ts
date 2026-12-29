import type { ApplicationConfig } from './application.ts';
import type { ProjectManifest } from './project-manifest.ts';

/** The one page/path mapping used by generated applications. */
export const applicationPages = (manifest: Pick<ProjectManifest, 'pages' | 'shell'>) => {
  const home = manifest.shell.homePageId;
  return manifest.pages.map((page) => ({
    ...page,
    path: (home ? page.pageId === home : page.slug === 'home') ? '/' : `/${page.slug}`,
  }));
};

export const applicationAccess = (
  auth: ApplicationConfig['auth'] | undefined,
  shell: Pick<ProjectManifest['shell'], 'loginPageId' | 'homePageId'>,
  pageId: string,
  authenticated: boolean,
): 'allow' | 'login' | 'home' | 'misconfigured' => {
  if (!auth?.enabled || !pageId) return 'allow';
  if (pageId === shell.loginPageId) {
    if (!authenticated) return 'allow';
    return shell.homePageId && shell.homePageId !== pageId ? 'home' : 'misconfigured';
  }
  if (authenticated || auth.publicPageIds.includes(pageId)) return 'allow';
  return shell.loginPageId ? 'login' : 'misconfigured';
};

export const authenticatedHomePage = (
  pages: readonly { pageId: string; slug: string }[],
  shell: { loginPageId?: string; homePageId?: string },
) => {
  const candidates = pages.filter((page) => page.pageId !== shell.loginPageId);
  return (
    candidates.find((page) => page.pageId === shell.homePageId) ??
    candidates.find((page) => page.slug === 'home') ??
    candidates[0]
  )?.pageId;
};
