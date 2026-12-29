import { authenticatedHomePage, type ProjectSettings } from '@origamix/shared';
const examplePages = [
  { pageId: 'page_example_home', name: '工作台' },
  { pageId: 'page_example_users', name: '用户管理' },
];

// The layout editor can show example pages. Application preview needs a real page.
export const layoutPreview = (draft: ProjectSettings | undefined, previewPageId: string) => {
  if (!draft) return { previewPages: [], selectedPage: undefined, initialPageId: undefined };
  const { pages, shell, layout } = draft;
  const previewPages = shell.navigation === undefined ? [...pages, ...examplePages] : pages;
  const layoutPages = pages.filter((page) => !shell.standalonePageIds.includes(page.pageId));
  const home = (page: { pageId: string }) => page.pageId === shell.homePageId;
  const fallback = layout.enabled
    ? (layoutPages.find(home) ?? layoutPages[0] ?? previewPages.find(home) ?? previewPages[0])
    : pages[0];
  const selectedPage = previewPages.find((page) => page.pageId === previewPageId) ?? fallback;
  const selectedId = pages.find((page) => page.pageId === selectedPage?.pageId)?.pageId;
  const initialPageId = layout.enabled
    ? (selectedId ?? shell.homePageId ?? pages[0]?.pageId)
    : pages[0]?.pageId;
  return { previewPages, selectedPage, initialPageId };
};

export const applicationStartPage = (settings?: ProjectSettings) => {
  if (!settings) return;
  const { pages, shell, layout, application } = settings;
  if (application?.auth.enabled) return authenticatedHomePage(pages, shell) ?? pages[0]?.pageId;
  return (layout.enabled ? shell.homePageId : undefined) ?? pages[0]?.pageId;
};
