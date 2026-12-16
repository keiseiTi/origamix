// Origamix application shell 1.0.0
import { lazy, createElement, type ComponentType } from 'react';
import {
  createBrowserRouter,
  createHashRouter,
  Link,
  Navigate,
  type RouteObject,
} from 'react-router';
import Application from './application';
import ApplicationError from './application-error';
import { projectConfig } from '../project/project-config';
import { projectPages as pages } from '../project/project-pages';

const modules = import.meta.glob<{ default: ComponentType }>('../**/index.tsx');
const routes: RouteObject[] = pages.map((page) => {
  const load = modules[`../${projectConfig.pageDirectory}/${page.slug}/index.tsx`];
  if (!load) throw new Error(`页面入口不存在：${page.slug}`);
  return {
    handle: page.pageId,
    path: page.path,
    Component: lazy(load),
  };
});
if (pages.length && !pages.some((page) => page.path === '/'))
  routes.push({
    path: '/',
    Component: () => createElement(Navigate, { to: `/${pages[0]!.slug}`, replace: true }),
  });

const notFoundPageId = projectConfig.shell.notFoundPageId;
const notFound = pages.find((page) => page.pageId === notFoundPageId);
const loadNotFound = notFound
  ? modules[`../${projectConfig.pageDirectory}/${notFound.slug}/index.tsx`]
  : undefined;
const { routing } = projectConfig;
const createRouter = routing.mode === 'hash' ? createHashRouter : createBrowserRouter;
export const createApplicationRouter = () =>
  createRouter(
    [
      {
        Component: Application,
        ErrorBoundary: ApplicationError,
        children: routes.length
          ? [
              ...routes,
              {
                path: '*',
                handle: notFound?.pageId,
                ...(loadNotFound
                  ? { Component: lazy(loadNotFound) }
                  : {
                      element: createElement(
                        'main',
                        { className: 'p-8' },
                        createElement('h1', { className: 'text-lg font-semibold' }, '页面不存在'),
                        createElement(
                          Link,
                          {
                            to: '/',
                            className: 'mt-4 inline-block underline focus-visible:outline-2',
                          },
                          '返回首页',
                        ),
                      ),
                    }),
              },
            ]
          : [
              {
                path: '*',
                element: createElement(
                  'main',
                  { className: 'p-8' },
                  '项目还没有页面，请在 Origamix 中创建。',
                ),
              },
            ],
      },
    ],
    { basename: routing.mode === 'browser' ? routing.basePath : '/' },
  );
