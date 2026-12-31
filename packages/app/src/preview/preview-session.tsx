import {
  createOrigamixApp,
  OrigamixAppProvider,
  PageNavigationProvider,
  type OrigamixApp,
} from '@origamix/runtime';
import { applicationAccess, type PagePreviewSnapshot } from '@origamix/shared';
import { useEffect, useEffectEvent, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPreviewClient } from './request-session';
import type { ApplicationPreviewLayout } from './application-layout';

type Props = {
  snapshot?: PagePreviewSnapshot;
  layout: ApplicationPreviewLayout;
  pageId: string;
  navigate: (id: string) => void;
  fail: () => void;
  children: ReactNode;
};

// Each opaque frame owns one app. Only the page subtree changes on navigation.
export const PreviewSession = (props: Props) => {
  const [app, setApp] = useState<OrigamixApp>();
  const [initial] = useState({
    ...props.layout,
    requests: props.snapshot?.requests,
    api: props.snapshot?.api,
    environmentId: props.snapshot?.environmentId,
  });
  const fail = useEffectEvent(props.fail);
  useEffect(() => {
    let current: OrigamixApp | undefined;
    let disposed = false;
    void (async () => {
      try {
        current = createOrigamixApp(initial.application, {
          client: createPreviewClient(initial.application, initial, location.origin),
        });
        await current.initialize();
        if (disposed) return;
        setApp(current);
      } catch {
        if (!disposed) fail();
      }
    })();
    const dispose = () => {
      disposed = true;
      current?.dispose();
    };
    window.addEventListener('pagehide', dispose);
    return () => {
      window.removeEventListener('pagehide', dispose);
      dispose();
    };
  }, [initial]);
  return app ? <Guard {...props} app={app} /> : null;
};

const Guard = ({ layout, pageId, navigate, fail, children, app }: Props & { app: OrigamixApp }) => {
  const { auth } = app;
  const authenticated = useSyncExternalStore(
    auth.subscribe,
    auth.isAuthenticated,
    auth.isAuthenticated,
  );
  const access = applicationAccess(layout.application?.auth, layout.shell, pageId, authenticated);
  const redirect = useEffectEvent(() => {
    const target =
      access === 'login'
        ? layout.shell.loginPageId
        : access === 'home'
          ? layout.shell.homePageId
          : undefined;
    if (target && layout.pages.some((page) => page.pageId === target)) navigate(target);
    else fail();
  });
  useEffect(() => {
    if (access !== 'allow') redirect();
  }, [access, pageId]);
  return access === 'allow' ? (
    <OrigamixAppProvider app={app}>
      <PageNavigationProvider pages={layout.pages} onNavigate={navigate}>
        {children}
      </PageNavigationProvider>
    </OrigamixAppProvider>
  ) : null;
};

export const PageApiSession = ({
  snapshot,
  children,
}: {
  snapshot: PagePreviewSnapshot;
  children: ReactNode;
}) => {
  const [app, setApp] = useState<OrigamixApp>();
  useEffect(() => {
    const config = snapshot.application
      ? { ...snapshot.application, onInit: undefined }
      : undefined;
    const current = createOrigamixApp(config, {
      client: createPreviewClient(
        config,
        { api: snapshot.api, environmentId: snapshot.environmentId, requests: snapshot.requests },
        location.origin,
      ),
    });
    const dispose = () => current.dispose();
    window.addEventListener('pagehide', dispose);
    queueMicrotask(() => {
      if (current.status !== 'disposed') setApp(current);
    });
    return () => {
      window.removeEventListener('pagehide', dispose);
      dispose();
    };
  }, [snapshot.api, snapshot.environmentId, snapshot.application, snapshot.requests]);
  return app ? <OrigamixAppProvider app={app}>{children}</OrigamixAppProvider> : null;
};
