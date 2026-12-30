import { createHash } from 'node:crypto';
import { lookup } from 'node:dns';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { Agent } from 'undici';
import { createProvider, envApiKeyAuth, type Model } from '@earendil-works/pi-ai';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';
import { openAIResponsesApi } from '@earendil-works/pi-ai/api/openai-responses.lazy';
import type { ModelSettingsInput } from '@origamix/shared';
import { invalid } from '../../errors';

export type Custom = NonNullable<ModelSettingsInput['custom']>;
export type CustomRecord = { custom: Custom; model: string; pending: boolean };
export const normalizeCustom = (input: Custom) => {
  let url: URL;
  try {
    url = new URL(input.baseUrl);
  } catch {
    throw invalid('请填写完整的 HTTPS 地址');
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.port ||
    isIP(url.hostname.replace(/^\[|\]$/g, '')) ||
    !url.hostname.includes('.') ||
    url.hostname.endsWith('.local') ||
    url.hostname.endsWith('.localhost')
  )
    throw invalid('仅支持公网 HTTPS 域名和默认端口，不允许凭据、查询参数或片段');
  if (!input.name.trim() || input.maxTokens > input.contextWindow)
    throw invalid('请检查供应商名称与上下文长度');
  return { ...input, name: input.name.trim(), baseUrl: url.href.replace(/\/+$/, '') };
};
export const customId = (c: Custom) =>
  'custom-' +
  createHash('sha256')
    .update(JSON.stringify([c.protocol, c.baseUrl]))
    .digest('hex')
    .slice(0, 32);
// Validate at socket lookup, so DNS changes cannot redirect a checked address to a private host.
const dispatcher = new Agent({
  connect: {
    family: 4,
    autoSelectFamily: false,
    lookup: (host, options, done) => {
      lookup(host, { family: 4, all: true }, (error, addresses) => {
        if (
          error ||
          !addresses.length ||
          addresses.some((a) => ipaddr.parse(a.address).range() !== 'unicast')
        )
          return done(new Error('不可访问的模型地址'), '', 4);
        if (options.all) done(null, addresses, 4);
        else done(null, addresses[0]!.address, 4);
      });
    },
  },
});
export const scopedFetch =
  (custom: Custom): typeof fetch =>
  async (target, init) => {
    const url = new URL(target instanceof Request ? target.url : String(target));
    const base = new URL(custom.baseUrl);
    if (
      url.origin !== base.origin ||
      !url.pathname.startsWith(base.pathname.replace(/\/$/, '') + '/')
    )
      throw invalid('模型地址不匹配');
    const options = { ...init, dispatcher, redirect: 'error' as const };
    return fetch(target, options);
  };
export const validModelId = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-zA-Z0-9_][a-zA-Z0-9_.:/@-]{0,127}$/.test(id);
export const discover = async (c: Custom, key: string) => {
  try {
    const response = await scopedFetch(c)(c.baseUrl + '/models', {
      headers: { Authorization: 'Bearer ' + key },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok || !response.body) throw Error();
    const reader = response.body.getReader();
    let size = 0;
    const parts: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 1048576) {
        await reader.cancel();
        throw Error();
      }
      parts.push(value);
    }
    const { data } = JSON.parse(Buffer.concat(parts).toString()) as {
      data: { id?: unknown; reasoning?: boolean }[];
    };
    return [
      ...new Set(
        data
          .filter((item) => item?.reasoning !== false)
          .map((item) => item?.id)
          .filter(validModelId),
      ),
    ].slice(0, 500);
  } catch {
    throw invalid('无法获取模型列表，请检查地址和密钥，或手动输入模型 ID');
  }
};
export const customProvider = ({ custom: c, model: id }: CustomRecord) => {
  const provider = customId(c);
  const model: Model<'openai-completions' | 'openai-responses'> = {
    provider,
    id,
    name: c.label || id,
    baseUrl: c.baseUrl,
    api: c.protocol,
    input: c.vision ? ['text', 'image'] : ['text'],
    reasoning: true,
    contextWindow: c.contextWindow,
    maxTokens: c.maxTokens,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    ...(c.protocol === 'openai-completions'
      ? { compat: { thinkingFormat: c.thinkingFormat, supportsStore: false } }
      : {}),
  };
  return createProvider({
    id: provider,
    name: c.name,
    baseUrl: c.baseUrl,
    auth: { apiKey: envApiKeyAuth('API Key', []) },
    models: [model],
    api: c.protocol === 'openai-completions' ? openAICompletionsApi() : openAIResponsesApi(),
  });
};
