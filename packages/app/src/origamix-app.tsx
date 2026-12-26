import type { AppServices } from './services/backend';
import { useEffect, useState } from 'react';
import { RouterProvider } from 'react-router';
import { createAppRouter } from './app-router';
import type { AppExtensions } from './extensions';

export const OrigamixApp = ({
  extensions,
  services,
}: {
  services?: AppServices;
  extensions?: AppExtensions;
}) => {
  const [initial] = useState({ extensions, services });
  const [router, setRouter] = useState<ReturnType<typeof createAppRouter>>();
  useEffect(() => {
    // Router creation installs history listeners. Skip a discarded StrictMode mount.
    let active = true;
    let instance: ReturnType<typeof createAppRouter> | undefined;
    queueMicrotask(() => {
      if (!active) return;
      instance = createAppRouter(initial.extensions, initial.services);
      setRouter(instance);
    });
    return () => {
      active = false;
      instance?.dispose();
    };
  }, [initial]);
  return router ? <RouterProvider router={router} /> : null;
};
