import {
  defaultApplicationConfig,
  applicationIssue,
  isApiExecutionManifest,
  type ApiExecutionManifest,
  type ApplicationConfig,
} from '@origamix/shared';
import { createApiRequest } from './project-request';
import { createTransport, type RequestTransport } from './request';

export interface RequestOptions {
  api?: ApiExecutionManifest;
  environmentId?: string;
  origin?: string;
  transport?: RequestTransport;
  preview?: { workbenchOrigin: string };
}

export const createRequestClient = (
  input: ApplicationConfig = defaultApplicationConfig(),
  options: RequestOptions = {},
) => {
  const config = structuredClone(input);
  const issue = applicationIssue(config);
  if (issue) throw new Error(issue);
  const controller = new AbortController();
  const { signal } = controller;
  const api = structuredClone(options.api);
  if (api && !isApiExecutionManifest(api)) throw new Error('接口执行清单无效');
  const transport = createTransport(
    config,
    signal,
    options.preview ? undefined : options.origin,
    options.preview?.workbenchOrigin,
    options.transport,
  );
  const { auth, resolveURL, timeout, send } = transport;
  const apiRequest = createApiRequest(
    transport,
    config.auth,
    api,
    options.environmentId,
    options.transport
      ? (options.origin ?? 'https://transport.invalid')
      : options.preview
        ? undefined
        : options.origin,
  );
  const methods = new Map(api?.operations.map((op) => [op.apiId, op.method]));
  const request = (path: string, options: RequestInit = {}) => {
    const deadline = AbortSignal.timeout(timeout);
    return send(resolveURL(path), {
      ...options,
      signal: options.signal ? AbortSignal.any([deadline, options.signal]) : deadline,
    });
  };

  return Object.freeze({
    signal,
    auth,
    request,
    apiRequest,
    apiMethod: (id: string) => methods.get(id),
    resolveURL,
    timeout,
    dispose: () => controller.abort(),
  });
};
export type RequestClient = ReturnType<typeof createRequestClient>;
