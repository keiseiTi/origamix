import { ApiLibrary } from './features/api-library';
import { MaterialCenter } from './features/material-center';
import { defaultAppServices } from './services/backend';
import { WorkbenchProvider } from './store/workbench-provider';
import { createBrowserRouter, createHashRouter } from 'react-router';
import App from './app';
import { ExtensionPage } from './extension-page';
import { ExtensionContext, type AppExtensions } from './extensions';
import { workbenchHost } from './lib/workbench-host';

export const createAppRouter = (extensions: AppExtensions = {}, services = defaultAppServices) => {
  const routes = [
    { path: '/api-center', label: 'API 中心', component: ApiLibrary },
    { path: '/materials', label: '物料中心', component: MaterialCenter },
    ...(extensions.routes ?? []),
  ];
  const paths = new Set<string>();
  for (const { path } of routes) {
    if (!/^\/[a-z][a-z0-9-]*$/.test(path) || paths.has(path))
      throw new Error('扩展页面路径无效或重复：' + path);
    paths.add(path);
  }
  const ids = new Set<string>();
  for (const { id } of extensions.settings ?? []) {
    if (!id.trim() || ids.has(id)) throw new Error('扩展设置 ID 为空或重复：' + id);
    ids.add(id);
  }
  const file = window.location.protocol === 'file:';
  // Desktop IPC trusts only the entry document, including when it is served over HTTP.
  const createRouter =
    file || workbenchHost() === 'desktop' ? createHashRouter : createBrowserRouter;
  const element =
    file && workbenchHost() !== 'desktop' ? (
      <p role='alert' className='p-6'>
        桌面工作台初始化失败。请退出并重新打开 Origamix。
      </p>
    ) : (
      <WorkbenchProvider services={services}>
        <ExtensionContext.Provider value={extensions}>
          <App>
            <ExtensionPage pages={routes} />
          </App>
        </ExtensionContext.Provider>
      </WorkbenchProvider>
    );
  return createRouter([{ path: '*', element }]);
};
