import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { createOrigamixApp, OrigamixAppProvider } from '@origamix/runtime';
import { projectConfig } from './project/project-config';
import router from './app/router';
import './index.css';

const app = createOrigamixApp(projectConfig.application, {
  origin: window.location.origin,
});
void app.initialize();
if (import.meta.hot) import.meta.hot.dispose(() => app.dispose());
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <OrigamixAppProvider app={app}>
      <RouterProvider router={router} />
    </OrigamixAppProvider>
  </StrictMode>,
);
