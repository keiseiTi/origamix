import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type Socket } from 'node:net';
import electronPath from 'electron';
import { desktopRoot, workspaceRoot } from './build-options.ts';
import { createDesktopControl } from './desktop-control.ts';
import * as config from '../src/main/config.ts';

export const launchDesktop = async (env: NodeJS.ProcessEnv, rendererUrl: string) => {
  const debug = config.desktopDebug(env)
    ? [
        `--inspect=${config.desktopPort(env, 'ORIGAMIX_INSPECT_PORT')}`,
        `--remote-debugging-port=${config.desktopPort(env, 'ORIGAMIX_DEBUG_PORT')}`,
      ]
    : [];
  const launchEnv: NodeJS.ProcessEnv = {
    ...env,
    ELECTRON_RENDERER_URL: rendererUrl,
    ORIGAMIX_DEVELOPMENT_CONTROL: '1',
  };
  delete launchEnv.ELECTRON_RUN_AS_NODE;
  delete launchEnv.ORIGAMIX_DEVELOPMENT_PIPE;

  let socket: Socket | undefined;
  const pipe = process.platform === 'win32' ? createServer() : undefined;
  if (pipe) {
    const pipePath = '\\\\.\\pipe\\origamix-dev-' + randomUUID();
    pipe.on('connection', (connection) => {
      if (socket) {
        connection.destroy();
        return;
      }
      socket = connection;
      socket.on('error', () => socket?.destroy());
      pipe.close();
    });
    await once(pipe.listen(pipePath), 'listening');
    launchEnv.ORIGAMIX_DEVELOPMENT_PIPE = pipePath;
  }

  const child = spawn(electronPath as unknown as string, [...debug, desktopRoot], {
    cwd: workspaceRoot,
    stdio: [pipe ? 'ignore' : 'pipe', 'pipe', 'inherit'],
    env: launchEnv,
  });
  const closePipe = () => {
    if (pipe?.listening) pipe.close();
    socket?.destroy();
  };
  child.once('exit', closePipe);
  child.once('error', closePipe);
  child.stdout?.on('data', (data) => process.stdout.write(data));
  return { child, control: createDesktopControl(child, pipe ? () => socket : undefined) };
};
