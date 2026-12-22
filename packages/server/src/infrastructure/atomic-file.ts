import { link, open, rename, rm } from 'node:fs/promises';
import { nanoid } from 'nanoid';

/** The caller owns path authorization and parent-directory creation. */
const publishFile = async (
  path: string,
  contents: string | Uint8Array,
  mode: 'create' | 'replace',
  beforeRename?: () => Promise<void>,
): Promise<void> => {
  const temporary = `${path}.${nanoid()}.tmp`;
  const handle = await open(temporary, 'wx', 0o600);
  try {
    try {
      await handle.writeFile(contents, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (mode === 'create') {
      await link(temporary, path);
    } else {
      await beforeRename?.();
      await rename(temporary, path);
      return;
    }
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
  await rm(temporary);
};

// Linking the fully written file fails with EEXIST if another writer created the destination.
export const createFileAtomically = (path: string, contents: string): Promise<void> =>
  publishFile(path, contents, 'create');

export const writeFileAtomically = (
  path: string,
  contents: string | Uint8Array,
  beforeRename?: () => Promise<void>,
): Promise<void> => publishFile(path, contents, 'replace', beforeRename);

export const writeJsonAtomically = (
  path: string,
  value: unknown,
  beforeRename?: () => Promise<void>,
): Promise<void> => writeFileAtomically(path, `${JSON.stringify(value, null, 2)}\n`, beforeRename);
