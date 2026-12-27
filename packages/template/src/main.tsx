import { isProjectApiDocument } from '@origamix/shared';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { createOrigamixApp, OrigamixAppProvider } from '@origamix/runtime';
import { projectConfig } from './project/project-config';
import { createApplicationRouter } from './app/router';
import './index.css';

const catalogs = import.meta.glob('../origamix.api.json', { eager: true, import: 'default' });
const api = catalogs['../origamix.api.json'];
if (api !== undefined && (!isProjectApiDocument(api) || api.projectId !== projectConfig.projectId))
  throw new Error('项目 API 文件无效或归属不符');
const app = createOrigamixApp(projectConfig.application, {
  origin: window.location.origin,
  api,
  environmentId:
    import.meta.env.VITE_ORIGAMIX_API_ENV ||
    (api?.environments.length === 1 ? api.environments[0]?.environmentId : undefined),
});
const root = createRoot(document.getElementById('root')!);
let router: ReturnType<typeof createApplicationRouter> | undefined;
let disposed = false;
const start = async () => {
  root.render(
    <main role='status' className='p-8'>
      正在初始化应用…
    </main>,
  );
  try {
    await app.initialize();
  } catch {
    if (!disposed)
      root.render(
        <main role='alert' className='p-8'>
          应用初始化失败，请检查网络或项目配置。
          <button className='ml-3 underline' onClick={() => void start()}>
            重试
          </button>
        </main>,
      );
    return;
  }
  if (disposed || router) return;
  router = createApplicationRouter();
  root.render(
    <StrictMode>
      <OrigamixAppProvider app={app}>
        <RouterProvider router={router} />
      </OrigamixAppProvider>
    </StrictMode>,
  );
};
void start();
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    disposed = true;
    root.unmount();
    router?.dispose();
    app.dispose();
  });
