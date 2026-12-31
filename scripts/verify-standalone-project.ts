import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const run = async (command: string, args: string[], cwd: string, env = process.env) => {
  const child = spawn(command, args, { cwd, env, stdio: 'inherit', timeout: 120000 });
  const [status, signal] = await once(child, 'close');
  if (status !== 0) throw new Error(`${command} ${args[0]} failed: ${signal ?? status}`);
};

export const verifyStandaloneProject = async (project: string, archives: string) => {
  const packagePath = join(project, 'package.json');
  const manifest = JSON.parse(await readFile(packagePath, 'utf8'));
  const dependencies = { ...manifest.dependencies, ...manifest.devDependencies };
  for (const [name, version] of Object.entries(dependencies)) {
    if (
      /^@origamix\/(api-core|app|editor|server|ui)$/.test(name) ||
      /^(workspace:|link:|file:)/.test(String(version))
    )
      throw new Error('交付依赖无法独立安装 ' + name);
  }
  manifest.pnpm = { ...manifest.pnpm, overrides: { ...manifest.pnpm?.overrides } };
  const sharedArchives = process.env.ORIGAMIX_TEST_ARCHIVE_DIR;
  const archiveDirectory = sharedArchives ?? archives;
  for (const kind of ['shared', 'runtime', 'materials']) {
    const name = `@origamix/${kind}`;
    const archive = join(archiveDirectory, `origamix-${kind}-${manifest.dependencies[name]}.tgz`);
    if (!sharedArchives || !existsSync(archive))
      await run(
        process.execPath,
        [...process.execArgv, fileURLToPath(new URL('./pack-public.ts', import.meta.url)), kind],
        process.cwd(),
        { ...process.env, ORIGAMIX_PACK_DIR: archiveDirectory },
      );
    manifest.pnpm.overrides[name] = `file:${archive}`;
  }
  await writeFile(packagePath, JSON.stringify(manifest, null, 2));
  for (const args of [['install', '--ignore-scripts'], ['typecheck'], ['build']])
    await run(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', args, project);
  const output = join(project, 'dist');
  for (const path of await readdir(output, { recursive: true })) {
    if (path.endsWith('origamix.contracts.json')) throw new Error('构建目录包含设计期契约');
    if (!path.endsWith('.js')) continue;
    const code = await readFile(join(output, path), 'utf8');
    if (/origamix\.contracts\.json|@origamix\/api-core|SCENE_ONLY_05/.test(code))
      throw new Error('运行产物包含设计期依赖或场景');
  }
};
