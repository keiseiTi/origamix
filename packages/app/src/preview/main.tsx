import { ComponentPreviewApp } from './component-preview-app';
import { toast } from '@/lib/workbench-toast';
import { Toaster } from '@origamix/ui';
import { createRoot } from 'react-dom/client';
import { PreviewApp } from './preview-app';
import './preview.css';

createRoot(document.getElementById('root')!).render(
  <Toaster toastManager={toast}>
    {new URLSearchParams(location.search).get('component') === '1' ? (
      <ComponentPreviewApp />
    ) : (
      <PreviewApp />
    )}
  </Toaster>,
);
