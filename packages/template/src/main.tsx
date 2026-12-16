import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { createOrigamixApp, OrigamixAppProvider } from '@origamix/runtime';
import { projectConfig } from './project/project-config';
import { createApplicationRouter } from './app/router';
import './index.css';

const app = createOrigamixApp(projectConfig.application, {
  origin: window.location.origin,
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
