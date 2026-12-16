import {
  applicationIssue,
  defaultApplicationConfig,
  type ApplicationConfig,
} from '@origamix/shared';
import { createAppStore } from './store';
import { createTransport } from './request';

export const createOrigamixApp = (
  input: ApplicationConfig = defaultApplicationConfig(),
  options: { origin?: string } = {},
) => {
  const config = structuredClone(input);
  const issue = applicationIssue(config);
  if (issue) throw new Error(issue);
  const controller = new AbortController();
  const { signal } = controller;
  const store = createAppStore(config.variables, signal);
  const { auth, resolveURL, timeout, send } = createTransport(config, signal, options.origin);
  let ready = false;
  const initialize = () => {
    signal.throwIfAborted();
    ready = true;
    return Promise.resolve();
  };
  const request = (path: string, options: RequestInit = {}) => {
    const deadline = AbortSignal.timeout(timeout);
    return send(resolveURL(path), {
      ...options,
      signal: options.signal ? AbortSignal.any([deadline, options.signal]) : deadline,
    });
  };
  return Object.freeze({
    store,
    auth,
    request,
    resolveURL,
    timeout,
    initialize,
    get status() {
      return signal.aborted ? 'disposed' : ready ? 'ready' : 'created';
    },
    dispose: () => controller.abort(),
  });
};
export type OrigamixApp = ReturnType<typeof createOrigamixApp>;
