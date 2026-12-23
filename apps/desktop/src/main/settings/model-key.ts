import { app, safeStorage } from 'electron';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';

export const loadModelKey = async () => {
  if (
    !safeStorage.isEncryptionAvailable() ||
    (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
  )
    return undefined;
  const path = join(app.getPath('userData'), 'model-key.bin');
  try {
    return { key: safeStorage.decryptString(await readFile(path)), persist: undefined };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
      throw new Error('无法读取模型主密钥，请检查系统钥匙串或恢复原文件', { cause: error });
  }
  const key = randomBytes(32).toString('base64');
  // Persist only after Server has verified the database. A missing key for
  // existing ciphertext must never be silently replaced by a fresh one.
  return {
    key,
    persist: () => writeFile(path, safeStorage.encryptString(key), { flag: 'wx', mode: 0o600 }),
  };
};
