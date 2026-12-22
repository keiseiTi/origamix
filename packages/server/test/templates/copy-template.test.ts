import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { copyTemplate } from '@/templates/copy-template';

it('copies only portable source files and excludes workspace dependencies and symlinks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'origamix-template-'));
  const source = join(root, 'source');
  const target = join(root, 'copy');
  try {
    await mkdir(join(source, 'src'), { recursive: true });
    for (const name of ['node_modules', 'dist', '.git']) {
      await mkdir(join(source, name));
      await writeFile(join(source, name, 'sentinel'), 'must not copy');
    }
    await mkdir(join(source, 'vendor'));
    await writeFile(join(source, 'vendor', 'runtime.tgz'), 'runtime');
    await writeFile(join(source, 'vendor', 'materials.tgz'), 'materials');
    await writeFile(join(source, 'vendor', 'private.tgz'), 'must not copy');
    await writeFile(join(source, 'package.json'), '{}');
    await writeFile(join(source, 'src', 'main.tsx'), 'export {};');
    await writeFile(join(source, '.env'), 'PRIVATE=not-for-export');
    for (const name of ['.env', '.env.local', 'backup.zip', 'private.tgz']) {
      await writeFile(join(source, 'src', name), 'must not copy');
    }
    const outside = join(root, 'outside');
    if (process.platform === 'win32') {
      await mkdir(outside);
      await writeFile(join(outside, 'sentinel.ts'), 'must not copy');
      await symlink(outside, join(source, 'src', 'linked'), 'junction');
    } else {
      await writeFile(outside, 'outside');
      await symlink(outside, join(source, 'src', 'linked.ts'), 'file');
    }
    await copyTemplate(source, target);
    expect((await readdir(target)).sort()).toEqual(['package.json', 'src']);
    expect(await readdir(join(target, 'src'))).toEqual(['main.tsx']);
    expect(await readFile(join(target, 'src', 'main.tsx'), 'utf8')).toBe('export {};');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
