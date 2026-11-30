import { app, safeStorage } from 'electron';
import { join } from 'node:path';
import { writeFile, readFile, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { defaultModelReference, modelProviders } from '@origamix/server/model-catalog';

interface StoredModelSettings {
  provider: string;
  model: string;
  encryptedApiKeys: Record<string, string>;
}

const isSupportedModel = (provider: unknown, model: unknown): boolean =>
  modelProviders.some(
    (entry) => entry.id === provider && entry.models.some(({ id }) => id === model),
  );

const modelSettingsPath = (): string => {
  return join(app.getPath('userData'), 'model-settings.json');
};

export const readModelSettings = async (): Promise<StoredModelSettings> => {
  const encryptedApiKeys: Record<string, string> = {};
  try {
    const value = JSON.parse(
      await readFile(modelSettingsPath(), 'utf8'),
    ) as Partial<StoredModelSettings> & {
      encryptedApiKey?: unknown;
    };
    for (const { id } of modelProviders) {
      const key = value.encryptedApiKeys?.[id];
      if (typeof key === 'string' && key) encryptedApiKeys[id] = key;
    }
    if (!encryptedApiKeys.deepseek && typeof value.encryptedApiKey === 'string')
      encryptedApiKeys.deepseek = value.encryptedApiKey;
    if (value.provider && value.model && isSupportedModel(value.provider, value.model))
      return { provider: value.provider, model: value.model, encryptedApiKeys };
  } catch {
    // A missing or malformed settings file starts with the default model.
  }
  return { ...defaultModelReference, encryptedApiKeys };
};

export const decryptModelApiKey = (encryptedKey?: string): string | undefined => {
  if (!encryptedKey || !safeStorage.isEncryptionAvailable()) return undefined;
  try {
    return safeStorage.decryptString(Buffer.from(encryptedKey, 'base64'));
  } catch {
    return undefined;
  }
};

export const readModelApiKey = async (provider?: string): Promise<string | undefined> => {
  if (!provider || !modelProviders.some(({ id }) => id === provider)) return undefined;
  const { encryptedApiKeys } = await readModelSettings();
  return decryptModelApiKey(encryptedApiKeys[provider]);
};

let pendingModelSave: Promise<unknown> = Promise.resolve();

export const saveModelSettings = (input: unknown): Promise<{ hasApiKey: boolean }> => {
  const save = pendingModelSave.then(async () => {
    if (!input || typeof input !== 'object') throw new Error('暂不支持该模型配置');
    const { provider, model, apiKey: rawKey } = input as Record<string, unknown>;
    if (
      typeof provider !== 'string' ||
      typeof model !== 'string' ||
      !isSupportedModel(provider, model)
    )
      throw new Error('暂不支持该模型配置');
    if (rawKey !== undefined && typeof rawKey !== 'string') throw new Error('API Key 格式无效');
    const apiKey = rawKey?.trim();
    const { encryptedApiKeys } = await readModelSettings();
    if (!apiKey && !decryptModelApiKey(encryptedApiKeys[provider]))
      throw new Error('请输入此站点的 API Key');
    if (apiKey && apiKey.length < 8) throw new Error('API Key 格式无效');
    if (apiKey && !safeStorage.isEncryptionAvailable())
      throw new Error('当前系统无法安全保存 API Key');
    if (apiKey) encryptedApiKeys[provider] = safeStorage.encryptString(apiKey).toString('base64');

    const path = modelSettingsPath();
    const temporaryPath = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(
        temporaryPath,
        `${JSON.stringify({ provider, model, encryptedApiKeys }, null, 2)}\n`,
        {
          mode: 0o600,
          flag: 'wx',
        },
      );
      await rename(temporaryPath, path);
    } finally {
      await rm(temporaryPath, { force: true });
    }
    return { hasApiKey: true };
  });
  pendingModelSave = save.catch(() => undefined);
  return save;
};
