import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const workspaceRoot = fileURLToPath(new URL('../', import.meta.url));

export const resolvePnpmCommand = (args: string[]) => {
  // pnpm scripts provide the actual CLI path, even when PATH only has a Windows shim.
  const pnpmPath = process.env.npm_execpath;
  const pnpmScript = pnpmPath && /\.[cm]?js$/i.test(pnpmPath) ? pnpmPath : undefined;
  return {
    command: pnpmScript ? process.execPath : (pnpmPath ?? 'pnpm'),
    args: pnpmScript ? [pnpmScript, ...args] : args,
  };
};

export const runPnpm = (...args: string[]) => {
  const { command, args: commandArgs } = resolvePnpmCommand(args);
  const result = spawnSync(command, commandArgs, { cwd: workspaceRoot, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};
