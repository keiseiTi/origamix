import {
  type ProjectApiDocument,
  isProjectApiDocument,
  applicationIssue,
  initializationDocument,
  defaultApplicationConfig,
  type ApplicationConfig,
} from '@origamix/shared';
import { createEngine } from '../engine';
import { withFlowEngine } from '../flow';
import { logicNodes } from '../logic-nodes';
import { createAppStore } from './store';
import { createApiRequest } from './project-request';
import { createTransport } from './request';

export const createOrigamixApp = (
  input: ApplicationConfig = defaultApplicationConfig(),
  options: {
    api?: ProjectApiDocument;
    environmentId?: string;
    origin?: string;
    preview?: { workbenchOrigin: string; simulateLogin: boolean };
  } = {},
) => {
  const config = structuredClone(input);
  const issue = applicationIssue(config);
  if (issue) throw new Error(issue);
  const controller = new AbortController();
  const { signal } = controller;
  const store = createAppStore(config.variables, signal);
  const api = structuredClone(options.api);
  if (api && !isProjectApiDocument(api)) throw new Error('项目 API 文档无效');
  const transport = createTransport(
    config,
    signal,
    options.preview ? undefined : options.origin,
    options.preview?.workbenchOrigin,
  );
  const { auth, resolveURL, timeout, send, simulateLogin } = transport;
  const apiRequest = createApiRequest(
    transport,
    config.auth,
    api,
    options.environmentId,
    options.preview ? undefined : options.origin,
  );
  const methods = new Map(api?.operations.map((op) => [op.apiId, op.method]));
  let status: 'created' | 'initializing' | 'ready' | 'error' = 'created';
  let pending: Promise<void> | undefined;

  const run = async (): Promise<void> => {
    signal.throwIfAborted();
    if (!config.onInit) return;
    const schema = initializationDocument(config.onInit);
    const engine = createEngine(schema, app);
    let cancel: () => void;
    const aborted = new Promise<never>((_, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener('abort', cancel, { once: true });
    });
    try {
      withFlowEngine({
        engine,
        schema,
        logicNodes: {
          ...logicNodes,
          start: () => undefined,
          interfaceRequest: async (context) => {
            const result = (await logicNodes.interfaceRequest!(context)) as {
              ok: boolean;
              status: number;
            };
            // An expired session is a normal branch of the project's initialization flow.
            if (!result.ok && !config.auth.unauthorizedStatus.includes(result.status))
              throw new Error('应用初始化请求失败');
            return result;
          },
        },
      });
      await Promise.race([engine.injectionCallback.app!.onInit![0]!(), aborted]);
    } finally {
      signal.removeEventListener('abort', cancel!);
      engine.dispose();
    }
  };
  const initialize = (): Promise<void> => {
    if (signal.aborted) return Promise.reject(signal.reason);
    if (pending) return pending;
    status = 'initializing';
    pending = Promise.resolve()
      .then(run)
      .then(() => {
        signal.throwIfAborted();
        if (options.preview?.simulateLogin && config.auth.enabled) simulateLogin();
        status = 'ready';
      })
      .catch((error: unknown) => {
        status = 'error';
        pending = undefined;
        if (!signal.aborted) {
          auth.clear();
          store.resetAll();
        }
        throw error;
      });
    return pending;
  };
  const request = (path: string, options: RequestInit = {}) => {
    const deadline = AbortSignal.timeout(timeout);
    return send(resolveURL(path), {
      ...options,
      signal: options.signal ? AbortSignal.any([deadline, options.signal]) : deadline,
    });
  };
  const app = Object.freeze({
    store,
    auth,
    request,
    apiRequest,
    apiMethod: (id: string) => methods.get(id),
    resolveURL,
    timeout,
    initialize,
    get status() {
      return signal.aborted ? 'disposed' : status;
    },
    dispose: () => controller.abort(),
  });

  return app;
};

export type OrigamixApp = ReturnType<typeof createOrigamixApp>;
