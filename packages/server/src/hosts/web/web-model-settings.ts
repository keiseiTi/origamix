import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ModelSettings } from '@origamix/shared';
import { createPageAgentEngine } from '../../agent/page-agent-runtime';
import { defaultModelReference, modelProviders } from '../../agent/pi-runtime';
import { invalid } from '../../errors';
import { writeFileAtomically, writeJsonAtomically } from '../../infrastructure/atomic-file';
import { KeyedQueue } from '../../infrastructure/keyed-queue';

const providers = modelProviders.filter(({ id }) => id === defaultModelReference.provider);
const supportsModel = (model: unknown): model is string =>
  providers.some(({ models }) => models.some(({ id }) => id === model));

const seal = (key: Buffer, value: string) => {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString('base64');
};

const unseal = (key: Buffer, value: string) => {
  const bytes = Buffer.from(value, 'base64');
  const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8');
};

const readOptional = async (path: string) => {
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
};

export const openWebModelSettings = async (
  directory: string,
  getFallbackCredential?: () => Promise<string | undefined>,
) => {
  const { provider } = defaultModelReference;
  const path = join(directory, 'settings.json');
  const keyPath = join(directory, 'encryption.key');
  const queue = new KeyedQueue();
  const stored = await readOptional(path);
  let encryptionKey = await readOptional(keyPath);
  let model: string = defaultModelReference.model;
  let credential: string | undefined;
  if (stored) {
    const saved = JSON.parse(stored.toString('utf8')) as {
      model?: unknown;
      encryptedKey?: unknown;
    };
    if (!supportsModel(saved.model)) throw new Error('Web 模型配置中的模型不可用');
    model = saved.model;
    if (saved.encryptedKey !== undefined) {
      if (!encryptionKey || typeof saved.encryptedKey !== 'string')
        throw new Error('无法读取 Web 模型凭据');
      credential = unseal(encryptionKey, saved.encryptedKey);
    }
  }
  const fallbackCredential = await getFallbackCredential?.();
  const snapshot = () => {
    const apiKey = credential ?? fallbackCredential;
    return {
      modelRef: `${provider}/${model}`,
      engine: createPageAgentEngine(async (requestedProvider) =>
        requestedProvider === provider ? apiKey : undefined,
      ),
    };
  };
  let runModel = snapshot();

  const get = () => {
    const hasApiKey = Boolean(credential ?? fallbackCredential);
    const settings: ModelSettings = { provider, model, hasApiKey };
    return { settings, providers: providers.map((entry) => ({ ...entry, hasApiKey })) };
  };

  const save = (input: unknown) =>
    queue.run('model', async () => {
      if (!input || typeof input !== 'object') throw invalid('模型配置格式无效');
      const {
        provider: requestedProvider,
        model: requestedModel,
        apiKey,
      } = input as Record<string, unknown>;
      if (requestedProvider !== provider || !supportsModel(requestedModel))
        throw invalid('所选模型不可用');
      if (apiKey !== undefined && (typeof apiKey !== 'string' || apiKey.length > 4096))
        throw invalid('API Key 格式无效');
      const nextCredential = apiKey?.trim() || credential;
      if (!nextCredential && !fallbackCredential) throw invalid('请填写 API Key');
      await mkdir(directory, { recursive: true, mode: 0o700 });
      if (nextCredential && !encryptionKey) {
        const key = randomBytes(32);
        await writeFileAtomically(keyPath, key);
        encryptionKey = key;
      }
      await writeJsonAtomically(path, {
        model: requestedModel,
        encryptedKey:
          nextCredential && encryptionKey ? seal(encryptionKey, nextCredential) : undefined,
      });
      model = requestedModel;
      credential = nextCredential;
      runModel = snapshot();
      return { hasApiKey: get().settings.hasApiKey };
    });

  return { get, save, getRunModel: () => runModel };
};
