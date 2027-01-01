import type { ApiCenterProject, ApiScenario } from '@origamix/shared';
import type { ApiAssetPolicy, ProjectAccessPolicy, Actor } from '../actor';
import type { WebTransaction } from '../database/mysql-web';
import type { Static, TObject } from '@sinclair/typebox';
import type { RouteInput, RouteRegistrationContext } from './types';

type Awaitable<T> = T | Promise<T>;
export interface RequestIdentity {
  readonly subject: string;
  readonly workspaceId?: string;
}
export type IdentityProvider = (input: {
  requestId: string;
  cookie: string | undefined;
}) => Awaitable<RequestIdentity | undefined>;
export type { Actor, ApiAssetPolicy, ProjectAccessPolicy } from '../actor';
export type ApiSourceSnapshot = {
  project: ApiCenterProject;
  scenarios: ApiScenario[];
};
export type ApiSourceObserver = (
  transaction: WebTransaction,
  event: { actor: Actor; apiProjectId: string; kind: string; snapshot?: ApiSourceSnapshot },
) => Promise<void>;

export interface WebAccess {
  onApiSourceChange?: ApiSourceObserver;
  identity?: IdentityProvider;
  projectAccessPolicy?: ProjectAccessPolicy;
  apiAssetPolicy?: ApiAssetPolicy;
  accessPolicy?: (input: {
    requestId: string;
    actor?: Actor;
    identity?: RequestIdentity;
    method: string;
    route: string;
    params: unknown;
    query: unknown;
    body: unknown;
  }) => Awaitable<boolean>;
}
export type { DatabaseExtension, WebTransaction } from '../database/mysql-web';

export interface ExtensionRouter {
  transaction?: <T>(action: (transaction: WebTransaction) => Promise<T>) => Promise<T>;
  post: <Schema extends TObject>(
    name: string,
    schema: Schema,
    handle: (input: RouteInput<Static<Schema>>) => unknown,
  ) => void;
}

import type { ComponentDraftProvider } from '../component-contract';
export type { ComponentOrigin, ComponentDraftProvider } from '../component-contract';
export interface ServerExtensions {
  componentDraft?: (
    actor: Actor,
    ...args: Parameters<ComponentDraftProvider>
  ) => ReturnType<ComponentDraftProvider>;
  routes?: readonly ((router: ExtensionRouter) => void)[];
  onClose?: () => void | Promise<void>;
}

export const registerExtensionRoutes = ({
  server,
  input,
  route,
}: RouteRegistrationContext): void => {
  const extensions = input.extensions;
  if (!extensions) return;
  const router: ExtensionRouter = {
    transaction: input.host === 'web' ? input.transaction : undefined,
    post: (name, body, handle) => {
      if (!/^[a-z][a-z0-9-]*(?:\/[a-z][a-z0-9-]*)*$/.test(name))
        throw new Error('扩展接口必须使用静态路径');
      server.post('/api/v1/extensions/' + name, { schema: { body } }, route(handle));
    },
  };
  for (const register of extensions.routes ?? []) register(router);
  if (extensions.onClose) server.addHook('onClose', async () => extensions.onClose?.());
};
