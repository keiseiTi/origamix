import { fork } from 'node:child_process';
import { watch } from 'node:fs';
import { once } from 'node:events';
import { join } from 'node:path';
import {
  libraryNames,
  libraryWatchPaths,
  buildLibraries,
  watchSourceGroups,
} from '../../../scripts/lib/development-libraries.ts';
import { fileURLToPath } from 'node:url';
import { stopChild } from '../../../scripts/lib/child-process.ts';

// Rebuild complete dependency batches before replacing the running host.
export const runDevelopment = ({ entry, args = [] }: { entry: string; args?: string[] }) => {
  let worker: import('node:child_process').ChildProcess | undefined;
  let builder: import('node:child_process').ChildProcess | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopping = false,
    running = false;
  const dirty = new Set(libraryNames);
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const watchers: import('node:fs').FSWatcher[] = [];
  const run = async (script: string, cwd: string) => {
    const child = fork(script, [], { cwd, stdio: 'inherit' });
    builder = child;
    const [code] = await once(child, 'exit');
    builder = undefined;
    if (code !== 0 || stopping) throw new Error(`Build failed: ${script}`);
  };
  const update = async () => {
    if (running || stopping) return;
    running = true;
    const batch = new Set(dirty);
    dirty.clear();
    let failed = false;
    try {
      await buildLibraries(batch, root, run);
      await run(fileURLToPath(new URL('./build.ts', import.meta.url)), root);
      if (stopping) return;
      if (!dirty.size) {
        const previous = worker;
        worker = undefined;
        await stopChild(previous);
        if (stopping) return;
        worker = fork(entry, args, { stdio: ['inherit', 'inherit', 'inherit', 'ipc'] });
        worker.once('error', (error) => {
          console.error(error);
          void shutdown(1);
        });
        const next = worker;
        next.on('message', (message) => {
          if (process.connected && worker === next) process.send?.(message);
        });
        next.once('exit', (code) => {
          if (!stopping && worker === next) void shutdown(code ?? 1);
        });
      }
    } catch (error) {
      failed = true;
      console.error('Development build failed; save a watched source to retry:', error);
    } finally {
      running = false;
      // Only changes received during the build should trigger an automatic retry.
      if (dirty.size && !stopping) schedule();
      if (failed) for (const name of batch) dirty.add(name);
    }
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void update(), 400);
  };
  const shutdown = async (code = 0) => {
    if (stopping) return;
    stopping = true;
    clearTimeout(timer);
    watchers.forEach((watcher) => watcher.close());
    await Promise.all([stopChild(builder), stopChild(worker)]);
    process.exitCode = code;
  };
  const sourceGroups = {
    ...libraryWatchPaths,
    server: ['packages/server/src', 'packages/api-core/src'],
  };
  watchers.push(
    ...watchSourceGroups(root, sourceGroups, (name) => {
      dirty.add(name);
      if (!running) schedule();
    }),
  );
  for (const directory of ['apps/desktop', 'packages/server']) {
    try {
      watchers.push(
        watch(join(root, directory), (_event, filename) => {
          if (['package.json', 'tsconfig.json'].includes(filename ?? ''))
            console.info('[开发环境] 宿主配置已变化，请重新运行开发命令。');
        }),
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  // Tooling modules are cached by Node; changing them requires restarting the launcher.
  for (const directory of ['packages/server/scripts', 'apps/desktop/scripts', 'scripts/lib']) {
    try {
      watchers.push(
        watch(join(root, directory), () =>
          console.info('[开发环境] 启动工具已变化，请重新运行开发命令。'),
        ),
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
  void update();
};
