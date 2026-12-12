import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, createHashRouter, RouterProvider } from 'react-router';
import App from './app';
import { workbenchHost } from './lib/workbench-host';
import './main.css';

const root = createRoot(document.getElementById('root')!);
const isFile = window.location.protocol === 'file:';

if (isFile && workbenchHost() !== 'desktop') {
  root.render(
    <p role='alert' className='p-6'>
      桌面工作台初始化失败。请退出并重新打开 Origamix。
    </p>,
  );
} else {
  // Desktop loads the built document through file://; hash routes preserve that file path.
  const createRouter = isFile ? createHashRouter : createBrowserRouter;
  const router = createRouter([{ path: isFile ? '/' : '*', element: <App /> }]);

  root.render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
}
