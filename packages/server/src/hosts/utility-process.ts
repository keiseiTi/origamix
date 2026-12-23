import { createDesktopLogDestination } from '../logging/desktop-destination';
import { startServer } from '../server';

const controlPort = (
  process as typeof process & {
    parentPort?: {
      on: (event: 'message', listener: (event: { data: unknown }) => void) => void;
      postMessage: (message: unknown) => void;
    };
  }
).parentPort;
if (!controlPort) throw new Error('请使用 Server dev 命令或由 Electron Utility Process 启动');

let backend: Awaited<ReturnType<typeof startServer>> | undefined;
let logDestination: ReturnType<typeof createDesktopLogDestination> | undefined;
let starting = false;
let shuttingDown = false;
controlPort.on('message', async ({ data }) => {
  if (!data || typeof data !== 'object') return;
  const input = data as Record<string, unknown>;
  if (input.kind === 'shutdown') {
    shuttingDown = true;
    await backend?.close();
    await logDestination?.close();
    process.exit(0);
  }
  if (
    input.kind === 'grant' &&
    typeof input.grantId === 'string' &&
    typeof input.path === 'string'
  ) {
    backend?.registerGrant(input.grantId, input.path);
    return;
  }
  if (input.kind !== 'initialize' || starting || backend || shuttingDown) return;
  if (
    (input.port !== undefined &&
      (typeof input.port !== 'number' ||
        !Number.isInteger(input.port) ||
        input.port < 0 ||
        input.port > 65535)) ||
    typeof input.databasePath !== 'string' ||
    typeof input.templatePath !== 'string' ||
    typeof input.desktopToken !== 'string' ||
    typeof input.serviceInstanceId !== 'string'
  ) {
    controlPort.postMessage({ kind: 'error', message: '后台启动参数不完整' });
    return;
  }
  starting = true;
  try {
    logDestination =
      typeof input.logDirectory === 'string'
        ? createDesktopLogDestination(input.logDirectory, input.serviceInstanceId)
        : undefined;
    backend = await startServer({
      logDestination,
      port: typeof input.port === 'number' ? input.port : undefined,
      databasePath: input.databasePath,
      allowedOrigins:
        typeof input.workbenchOrigin === 'string' ? [input.workbenchOrigin] : undefined,
      templatePath: input.templatePath,
      desktopToken: input.desktopToken,
      serviceInstanceId: input.serviceInstanceId,
      modelEncryptionKey:
        typeof input.modelEncryptionKey === 'string' ? input.modelEncryptionKey : undefined,
    });
    controlPort.postMessage({
      kind: 'ready',
      port: backend.port,
      serviceInstanceId: input.serviceInstanceId,
    });
  } catch (error) {
    await logDestination?.close();
    controlPort.postMessage({
      kind: 'error',
      message: error instanceof Error ? error.message : '后台启动失败',
    });
  } finally {
    starting = false;
  }
});
