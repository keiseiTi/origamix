import type { ModelSettingsInput, ModelProviderOption } from '@origamix/shared';
import {
  customId,
  customProvider,
  discover,
  normalizeCustom,
  scopedFetch,
  validModelId,
  type CustomRecord,
} from './custom';
import { createHash } from 'node:crypto';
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

// Both databases key credentials by a 100-character provider slot. Keep old
// provider-wide slots readable and bind each new ciphertext to a distinct model slot.
const slot = ({ provider, model }: Selection) =>
  (provider.startsWith('custom-') ? 'endpoint:' : 'model:') +
  createHash('sha256')
    .update(JSON.stringify([provider, model]))
    .digest('hex');
const slots = new Set(
  modelProviders.flatMap((p) => p.models.map((m) => slot({ provider: p.id, model: m.id }))),
);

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
  const records = new Map<string, CustomRecord>();
  const none = { provider: '', model: '' };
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
  const keyOf = (config: ProviderConfig): string =>
    config.provider.startsWith('endpoint:') ? JSON.parse(decrypt(config)).key : decrypt(config);
  for (const config of configs) {
    if (config.provider.startsWith('endpoint:')) {
      const { record } = JSON.parse(decrypt(config)) as { record: CustomRecord };
      if (slot({ provider: customId(record.custom), model: record.model }) !== config.provider)
        throw invalid('自定义模型配置不匹配');
      records.set(config.provider, record);
    } else if (slots.has(config.provider) || modelProviders.some((p) => p.id === config.provider))
      decrypt(config);
    else continue;
    saved.set(config.provider, config);
  }
  const available = (choice: Selection) =>
    slots.has(slot(choice)) || records.get(slot(choice))?.pending === false;
  let active: Selection = !selection
    ? defaultModelReference
    : available(selection)
      ? { provider: selection.provider, model: selection.model }
      : none;
  const fallback = (provider: string) =>
    provider === 'deepseek' ? input.fallbackApiKey : undefined;
  const configFor = (choice: Selection) => saved.get(slot(choice)) ?? saved.get(choice.provider);
  const hasKey = (choice: Selection) => Boolean(configFor(choice) || fallback(choice.provider));
  const snapshot = ({ provider, model }: Selection, config?: ProviderConfig) => {
    return {
      source: config ? ('configured' as const) : ('environment' as const),
      modelRef: `${provider}/${model}`,
      engine: createPageAgentEngine(
        async (id) => {
          if (id !== provider) return undefined;
          return config ? keyOf(config) : fallback(provider);
        },
        records.get(slot({ provider, model })),
      ),
    };
  };
  let current = snapshot(active, configFor(active));
  // A project plan and its child page runs share the admission snapshot.
  const runs = new AsyncLocalStorage<typeof current>();

  const isCurrent = (choice: Selection) =>
    active.provider === choice.provider && active.model === choice.model && hasKey(active);
  const get = () => {
    const providers: (ModelProviderOption & { hasApiKey: boolean })[] = modelProviders.map((p) => {
      const models = p.models.map((m) => {
        const choice = { provider: p.id, model: m.id };
        return {
          ...m,
          hasApiKey: hasKey(choice),
          active: isCurrent(choice),
          dedicatedKey: saved.has(slot(choice)),
        };
      });
      return { ...p, models, hasApiKey: models.some((m) => m.hasApiKey) };
    });
    for (const { custom, model, pending } of records.values()) {
      const id = customId(custom);
      let provider = providers.find((p) => p.id === id);
      if (!provider) {
        provider = { id, name: custom.name, models: [], hasApiKey: true };
        providers.push(provider);
      }
      provider.models = [
        ...provider.models,
        {
          id: model,
          name: custom.label || model,
          custom,
          pending,
          hasApiKey: true,
          dedicatedKey: true,
          active: isCurrent({ provider: id, model }),
        },
      ];
    }
    return {
      settings: { ...active, hasApiKey: hasKey(active) },
      providers,
      ...(selection?.provider && !available(selection) && !active.provider
        ? { unavailable: true }
        : {}),
    };
  };
  const resolve = (body: unknown) => {
    if (!body || typeof body !== 'object') throw invalid('模型配置格式无效');
    const data = body as ModelSettingsInput;
    const { provider, model, apiKey, reuse } = data;
    const custom = data.custom && normalizeCustom(data.custom);
    const next = { provider: custom ? customId(custom) : provider, model };
    const previous = records.get(slot(next));
    if (custom || previous) {
      if (!validModelId(model) || (provider !== 'custom' && provider !== next.provider))
        throw invalid('自定义模型地址或 ID 无效');
      if (custom && provider === 'custom' && !data.create)
        throw invalid('请通过添加模型创建供应商');
    } else selectionFor(provider, model);
    if (
      apiKey !== undefined &&
      (typeof apiKey !== 'string' || apiKey.length > 4096 || /[\r\n]/.test(apiKey))
    )
      throw invalid('API Key 格式无效');
    const record = custom ? { custom, model, pending: !!data.draft } : previous;
    if (data.create && !data.discover && (saved.has(slot(next)) || isCurrent(next)))
      throw invalid('该模型已添加');
    if (data.remove) return { data, next, record, key: '', replace: false };
    const existing = reuse ? saved.get(slot({ ...next, model: reuse })) : configFor(next);
    if (reuse && (!existing || apiKey || records.get(existing.provider)?.pending))
      throw invalid('请选择本站已配置的密钥');
    const key = apiKey?.trim() || (existing ? keyOf(existing) : fallback(next.provider));
    if (!key) throw invalid('请填写 API Key');
    return {
      data,
      next,
      record,
      key,
      replace: Boolean(apiKey?.trim() || reuse || custom || data.create),
    };
  };
  const probe = async ({ next, key, record }: ReturnType<typeof resolve>) => {
    const { models } = createPiModels();
    if (record) models.setProvider(customProvider(record));
    const model = models.getModel(next.provider, next.model);
    if (!model?.reasoning) throw invalid('该模型不支持推理');
    const signal = AbortSignal.timeout(30000);
    try {
      const reply = await models.completeSimple(
        model,
        {
          messages: [
            {
              role: 'user',
              content: 'Compute 17 times 19. Call check_result with the numeric result.',
              timestamp: Date.now(),
            },
          ],
          tools: [
            {
              name: 'check_result',
              description: 'Submit the answer',
              parameters: {
                type: 'object',
                properties: { answer: { type: 'integer' } },
                required: ['answer'],
                additionalProperties: false,
              },
            },
          ],
        },
        {
          apiKey: key,
          maxTokens: Math.min(1024, model.maxTokens),
          maxRetries: 0,
          reasoning: 'medium',
          signal,
          ...(record ? { fetch: scopedFetch(record.custom), transport: 'sse' as const } : {}),
        },
      );
      if (reply.stopReason === 'error' || reply.stopReason === 'aborted')
        throw new Error(reply.errorMessage);
      if (
        !reply.content.some(
          (c) => c.type === 'toolCall' && c.name === 'check_result' && c.arguments.answer === 323,
        )
      )
        throw Error('missing-tool');
      if (
        record &&
        !(reply.usage.reasoning && reply.usage.reasoning > 0) &&
        !reply.content.some((c) => c.type === 'thinking' && c.thinking.trim())
      )
        throw Error('missing-thinking');
      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message === 'missing-tool') throw invalid('未验证工具调用能力，请检查模型和协议');
      if (message === 'missing-thinking') throw invalid('未检测到推理内容或推理用量，无法启用');
      if (signal.aborted) throw invalid('连接超时，请检查网络');
      if (/401|403|invalid.api.key/i.test(message))
        throw invalid('鉴权失败，请检查 API Key 和工作空间权限');
      if (/quota|balance|arrearage/i.test(message)) throw invalid('模型额度不足，请检查可用额度');
      if (/429|rate.limit/i.test(message)) throw invalid('模型请求受限，请稍后重试');
      throw invalid('连接失败，请检查网络、模型权限和服务商配置');
    }
  };
  const test = async (body: unknown) => {
    const resolved = resolve(body);
    if (resolved.data.remove) throw invalid('测试参数无效');
    if (resolved.data.discover) {
      if (!resolved.record) throw invalid('仅支持自定义供应商');
      return { ok: true, models: await discover(resolved.record.custom, resolved.key) };
    }
    return probe(resolved);
  };
  const save = (body: unknown) =>
    queue.run('model', async () => {
      const resolved = resolve(body);
      const { next, key, record, replace, data } = resolved;
      const id = slot(next);
      if (data.discover) throw invalid('保存参数无效');
      if (data.remove) {
        if (isCurrent(next) && !data.confirmStop) throw invalid('请先确认停用当前模型');
        if (!saved.has(id) && !isCurrent(next)) throw invalid('该模型未添加');
        const selected = isCurrent(next) ? none : active;
        await repository.save(selected, undefined, id);
        saved.delete(id);
        records.delete(id);
        if (selected !== active) {
          active = selected;
          current = snapshot(active);
        }
        return { hasApiKey: hasKey(active) };
      }
      const activate = data.activate !== false;
      if (record?.pending && (activate || isCurrent(next))) throw invalid('请先验证模型能力');
      if (data.draft && !data.custom) throw invalid('待验证配置无效');
      let config: ProviderConfig | undefined;
      if (replace) {
        if (!crypto)
          throw invalid(
            input.scope === 'local'
              ? '系统密钥存储不可用'
              : '请先配置 ORIGAMIX_WEB_MODEL_ENCRYPTION_KEY',
          );
        if (record && !record.pending) await probe(resolved);
        config = {
          provider: id,
          workspaceId: null,
          encryptedApiKey: crypto.seal(id, null, record ? JSON.stringify({ key, record }) : key),
        };
      }
      const selected = activate ? next : hasKey(active) ? active : none;
      await repository.save(selected, config);
      if (config) saved.set(id, config);
      if (record) records.set(id, record);
      if (selected !== active || slot(active) === id) {
        active = selected;
        current = snapshot(active, configFor(active));
      }
      return { hasApiKey: true };
    });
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
