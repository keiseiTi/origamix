import { defaultAppServices } from './services/backend';
import { AppServicesContext } from './services/context';
import { createBrowserRouter, createHashRouter } from 'react-router';
import App from './app';
import { ExtensionPage } from './extension-page';
import { ExtensionContext, type AppExtensions } from './extensions';
import { workbenchHost } from './lib/workbench-host';

export const createAppRouter = (extensions: AppExtensions = {}, services = defaultAppServices) => {
  const paths = new Set<string>();
  for (const { path } of extensions.routes ?? []) {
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
  const createRouter = file ? createHashRouter : createBrowserRouter;
  const element =
    file && workbenchHost() !== 'desktop' ? (
      <p role='alert' className='p-6'>
        桌面工作台初始化失败。请退出并重新打开 Origamix。
      </p>
    ) : (
      <AppServicesContext.Provider value={services}>
        <ExtensionContext.Provider value={extensions}>
          <App>
            {extensions.routes?.length ? <ExtensionPage pages={extensions.routes} /> : null}
          </App>
        </ExtensionContext.Provider>
      </AppServicesContext.Provider>
    );
  return createRouter([{ path: '*', element }]);
};
