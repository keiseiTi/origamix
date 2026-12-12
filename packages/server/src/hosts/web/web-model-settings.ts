import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { ModelSettings } from '@origamix/shared';
import { createPageAgentEngine } from '../../agent/page/page-agent-runtime';
import { defaultModelReference, modelProviders } from '../../agent/model/pi-runtime';
import type { WebModelSettingsScope } from '../../database/mysql-schema';
import { invalid } from '../../errors';
import { KeyedQueue } from '../../infrastructure/keyed-queue';
import type { WebModelSettingsRepository } from './web-model-settings-repository';

const providers = modelProviders.filter(({ id }) => id === defaultModelReference.provider);
const supportsModel = (model: unknown): model is string =>
  providers.some(({ models }) => models.some(({ id }) => id === model));

export const webModelEncryptionKey = (input?: string): Buffer | undefined => {
  if (input === undefined) return undefined;
  const key = Buffer.from(input, 'base64');
  if (key.length !== 32 || key.toString('base64') !== input)
    throw new Error('ORIGAMIX_WEB_MODEL_ENCRYPTION_KEY 必须为 32 字节的 Base64 编码');
  return key;
};

const seal = (key: Buffer, value: string, aad: Buffer) => {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce).setAAD(aad);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString('base64');
};

const unseal = (key: Buffer, value: string, aad: Buffer) => {
  try {
    const bytes = Buffer.from(value, 'base64');
    const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    cipher.setAAD(aad);
    cipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8');
  } catch {
    throw new Error('无法解密 Web 模型凭据，请检查对应的加密密钥');
  }
};

export const openWebModelSettings = async (
  repository: WebModelSettingsRepository,
  input: {
    scope: WebModelSettingsScope;
    encryptionKey?: Buffer;
    fallbackApiKey?: string;
  },
) => {
  const { provider } = defaultModelReference;
  const { encryptionKey, fallbackApiKey } = input;
  const aad = Buffer.from(`origamix:web-model:${input.scope}:${provider}`);
  const queue = new KeyedQueue();
  let model: string = defaultModelReference.model;
  let credential: string | undefined;
  const stored = await repository.get();
  if (stored) {
    if (!supportsModel(stored.model)) throw new Error('Web 模型配置中的模型不可用');
    model = stored.model;
    if (stored.encryptedApiKey !== null) {
      if (!encryptionKey)
        throw new Error('缺少 ORIGAMIX_WEB_MODEL_ENCRYPTION_KEY，无法读取已保存的 API Key');
      credential = unseal(encryptionKey, stored.encryptedApiKey, aad);
    }
  }

  const snapshot = () => {
    const apiKey = credential ?? fallbackApiKey;
    return {
      modelRef: `${provider}/${model}`,
      engine: createPageAgentEngine(async (requestedProvider) =>
        requestedProvider === provider ? apiKey : undefined,
      ),
    };
  };
  let runModel = snapshot();

  const get = () => {
    const hasApiKey = Boolean(credential ?? fallbackApiKey);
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
      if (!nextCredential && !fallbackApiKey) throw invalid('请填写 API Key');
      if (nextCredential && !encryptionKey)
        throw invalid('请先在 Web Server 配置 ORIGAMIX_WEB_MODEL_ENCRYPTION_KEY');

      await repository.save({
        model: requestedModel,
        encryptedApiKey:
          nextCredential && encryptionKey ? seal(encryptionKey, nextCredential, aad) : null,
      });
      model = requestedModel;
      credential = nextCredential;
      runModel = snapshot();
      return { hasApiKey: get().settings.hasApiKey };
    });

  return { get, save, getRunModel: () => runModel };
};
