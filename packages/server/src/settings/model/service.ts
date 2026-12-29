import { AsyncLocalStorage } from 'node:async_hooks';
import { createPageAgentEngine } from '../../agent/page/page-agent-runtime';
import {
  createPiModels,
  defaultModelReference,
  modelProviders,
} from '../../agent/model/pi-runtime';
import { invalid } from '../../errors';
import { KeyedQueue } from '../../infrastructure/keyed-queue';
import { credentials } from './credentials';
import type { ModelRepository, Selection, ProviderConfig } from './repository';

const selectionFor = (provider: unknown, model: unknown): Selection => {
  const entry = modelProviders.find((p) => p.id === provider);
  const choice = entry?.models.find((m) => m.id === model);
  if (!entry || !choice) throw invalid('所选模型不可用');
  return { provider: entry.id, model: choice.id };
};

export const openModelSettings = async (
  repository: ModelRepository,
  input: {
    scope: 'local' | 'development' | 'production';
    credentialOwner?: string;
    encryptionKey?: Buffer;
    fallbackApiKey?: string;
  },
) => {
  const crypto = input.encryptionKey
    ? credentials(
        input.encryptionKey,
        input.credentialOwner ? input.scope + '/' + input.credentialOwner : input.scope,
      )
    : undefined;
  const queue = new KeyedQueue();
  const { selection, configs } = await repository.get();
  // A removed provider must never silently route the next request to a different account.
  const available =
    selection &&
    modelProviders.some(
      (p) => p.id === selection.provider && p.models.some((m) => m.id === selection.model),
    );
  let active: Selection = !selection
    ? defaultModelReference
    : available
      ? { provider: selection.provider, model: selection.model }
      : { provider: '', model: '' };
  const saved = new Map<string, ProviderConfig>();
  const decrypt = (config: ProviderConfig) => {
    if (!crypto)
      throw invalid(
        input.scope === 'local'
          ? '系统密钥存储不可用，请检查系统钥匙串'
          : '请配置 ORIGAMIX_WEB_MODEL_ENCRYPTION_KEY',
      );
    return crypto.open(config.provider, config.workspaceId, config.encryptedApiKey);
  };
  for (const config of configs) {
    if (!modelProviders.some((p) => p.id === config.provider)) continue;
    decrypt(config);
    saved.set(config.provider, config);
  }
  const fallback = (provider: string) =>
    provider === 'deepseek' ? input.fallbackApiKey : undefined;
  const hasKey = (provider: string) => saved.has(provider) || Boolean(fallback(provider));
  const snapshot = ({ provider, model }: Selection, config?: ProviderConfig) => {
    return {
      source: config ? ('configured' as const) : ('environment' as const),
      modelRef: `${provider}/${model}`,
      engine: createPageAgentEngine(async (id) => {
        if (id !== provider) return undefined;
        return config ? decrypt(config) : fallback(provider);
      }),
    };
  };
  let current = snapshot(active, saved.get(active.provider));
  // A project plan and its child page runs share the admission snapshot.
  const runs = new AsyncLocalStorage<typeof current>();
  const get = () => ({
    settings: { ...active, hasApiKey: hasKey(active.provider) },
    providers: modelProviders.map((p) => ({
      ...p,
      hasApiKey: hasKey(p.id),
    })),
  });
  const resolve = (body: unknown) => {
    if (!body || typeof body !== 'object') throw invalid('模型配置格式无效');
    const { provider, model, apiKey } = body as Record<string, unknown>;
    const next = selectionFor(provider, model);
    if (
      apiKey !== undefined &&
      (typeof apiKey !== 'string' || apiKey.length > 4096 || /[\r\n]/.test(apiKey))
    )
      throw invalid('API Key 格式无效');
    const existing = saved.get(next.provider);
    const key = apiKey?.trim() || (existing ? decrypt(existing) : fallback(next.provider));
    if (!key) throw invalid('请填写 API Key');
    return { next, key, replace: Boolean(apiKey?.trim()) };
  };
  const save = (body: unknown) =>
    queue.run('model', async () => {
      const { next, key, replace } = resolve(body);
      if (replace && !crypto)
        throw invalid(
          input.scope === 'local'
            ? '系统密钥存储不可用'
            : '请先配置 ORIGAMIX_WEB_MODEL_ENCRYPTION_KEY',
        );
      const config =
        replace && crypto
          ? {
              provider: next.provider,
              workspaceId: null,
              encryptedApiKey: crypto.seal(next.provider, null, key),
            }
          : undefined;
      const nextRun = snapshot(next, config ?? saved.get(next.provider));
      await repository.save(next, config);
      if (config) saved.set(next.provider, config);
      active = next;
      current = nextRun;
      return { hasApiKey: true };
    });
  const test = async (body: unknown) => {
    const { next, key } = resolve(body);
    const { models } = createPiModels();
    const model = models.getModel(next.provider, next.model);
    if (!model) throw invalid('模型不可用');
    const signal = AbortSignal.timeout(30000);
    try {
      const reply = await models.completeSimple(
        model,
        { messages: [{ role: 'user', content: 'Reply OK', timestamp: Date.now() }] },
        { apiKey: key, maxTokens: 64, maxRetries: 0, signal },
      );
      if (reply.stopReason === 'error' || reply.stopReason === 'aborted')
        throw new Error(reply.errorMessage);
      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (signal.aborted) throw invalid('连接超时，请检查网络');
      if (/401|403|invalid.api.key/i.test(message))
        throw invalid('鉴权失败，请检查 API Key 和工作空间权限');
      if (/quota|balance|arrearage/i.test(message)) throw invalid('模型额度不足，请检查可用额度');
      if (/429|rate.limit/i.test(message)) throw invalid('模型请求受限，请稍后重试');
      throw invalid('连接失败，请检查网络、模型权限和服务商配置');
    }
  };
  return {
    get,
    save,
    test,
    getRunModel: () => runs.getStore() ?? current,
    captureModel: () => {
      const admitted = current;
      return <T>(action: () => T) => runs.run(admitted, action);
    },
  };
};
