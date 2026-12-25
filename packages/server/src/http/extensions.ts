import type { Static, TObject } from '@sinclair/typebox';
import type { RouteInput, RouteRegistrationContext } from './types';

export interface ExtensionRouter {
  post: <Schema extends TObject>(
    name: string,
    schema: Schema,
    handle: (input: RouteInput<Static<Schema>>) => unknown,
  ) => void;
}

export interface ServerExtensions {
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
    post: (name, body, handle) => {
      if (!/^[a-z][a-z0-9-]*(?:\/[a-z][a-z0-9-]*)*$/.test(name))
        throw new Error('扩展接口必须使用静态路径');
      server.post('/api/v1/extensions/' + name, { schema: { body } }, route(handle));
    },
  };
  for (const register of extensions.routes ?? []) register(router);
  if (extensions.onClose) server.addHook('onClose', async () => extensions.onClose?.());
};
