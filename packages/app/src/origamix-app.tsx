import { useEffect, useState } from 'react';
import { RouterProvider } from 'react-router';
import { createAppRouter } from './app-router';
import type { AppExtensions } from './extensions';

export const OrigamixApp = ({ extensions }: { extensions?: AppExtensions }) => {
  const [initial] = useState(extensions);
  const [router, setRouter] = useState<ReturnType<typeof createAppRouter>>();
  useEffect(() => {
    // Router creation installs history listeners. Skip a discarded StrictMode mount.
    let active = true;
    let instance: ReturnType<typeof createAppRouter> | undefined;
    queueMicrotask(() => {
      if (!active) return;
      instance = createAppRouter(initial);
      setRouter(instance);
    });
    return () => {
      active = false;
      instance?.dispose();
    };
  }, [initial]);
  return router ? <RouterProvider router={router} /> : null;
};
