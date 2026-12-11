import { publicPackage, publicPackageNames } from './public-packages.ts';
import { spawnSync } from 'node:child_process';
import { resolvePnpmCommand } from './run-pnpm.ts';
for (const name of publicPackageNames) {
  const { version } = await publicPackage(name);
  const { command, args } = resolvePnpmCommand([
    'view',
    `@origamix/${name}@${version}`,
    'version',
    '--json',
  ]);
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout: 30000,
  });
  if (result.error)
    throw new Error(
      `Registry lookup unavailable for @origamix/${name}@${version}: ${(result.error as NodeJS.ErrnoException).code ?? 'unknown'}`,
    );
  let response;
  try {
    response = JSON.parse(result.stdout);
  } catch {
    throw new Error(`Invalid registry response for @origamix/${name}@${version}`);
  }
  if (result.status !== 0 || response !== version)
    throw new Error(
      `Registry did not confirm @origamix/${name}@${version} (${response?.error?.code ?? 'version unavailable'}); publish/verify the release before delivery`,
    );
  console.info(`Registry version available: @origamix/${name}@${version}`);
}
