import { kimiCodingProvider } from '@earendil-works/pi-ai/providers/kimi-coding';
import { moonshotaiProvider } from '@earendil-works/pi-ai/providers/moonshotai';
import { moonshotaiCnProvider } from '@earendil-works/pi-ai/providers/moonshotai-cn';
import { googleProvider } from '@earendil-works/pi-ai/providers/google';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import { createModels } from '@earendil-works/pi-ai';
import { deepseekProvider } from '@earendil-works/pi-ai/providers/deepseek';
import { minimaxCnProvider } from '@earendil-works/pi-ai/providers/minimax-cn';
import { minimaxProvider } from '@earendil-works/pi-ai/providers/minimax';
import { qwenTokenPlanCnProvider } from '@earendil-works/pi-ai/providers/qwen-token-plan-cn';
import { qwenTokenPlanProvider } from '@earendil-works/pi-ai/providers/qwen-token-plan';
import { zaiCodingCnProvider } from '@earendil-works/pi-ai/providers/zai-coding-cn';
import { zaiProvider } from '@earendil-works/pi-ai/providers/zai';
import type { ModelProviderOption } from '@origamix/shared';

export const defaultModelReference = {
  provider: 'deepseek',
  model: 'deepseek-flash',
} as const;

const providers = [
  { provider: openaiProvider(), name: 'OpenAI' },
  { provider: googleProvider(), name: 'Google Gemini' },
  { provider: moonshotaiCnProvider(), name: 'Moonshot AI · 中国站' },
  { provider: moonshotaiProvider(), name: 'Moonshot AI · 国际站' },
  { provider: kimiCodingProvider(), name: 'Kimi Coding' },
  { provider: deepseekProvider(), name: 'DeepSeek' },
  { provider: zaiCodingCnProvider(), name: 'Z.AI Coding Plan · 中国站' },
  { provider: zaiProvider(), name: 'Z.AI Coding Plan · 国际站' },
  { provider: minimaxCnProvider(), name: 'MiniMax · 中国站' },
  { provider: minimaxProvider(), name: 'MiniMax · 国际站' },
  { provider: qwenTokenPlanCnProvider(), name: 'Qwen Token Plan · 中国站' },
  { provider: qwenTokenPlanProvider(), name: 'Qwen Token Plan · 国际站' },
];

export const modelProviders: readonly ModelProviderOption[] = providers
  .map(({ provider, name }) => ({
    id: provider.id,
    name,
    models: provider
      .getModels()
      .filter((m) => m.reasoning === true)
      .map(({ id, name }) => ({ id, name })),
  }))
  .filter((p) => p.models.length > 0);

export const createPiModels = () => {
  const models = createModels();
  for (const { provider } of providers) models.setProvider(provider);
  const model = models.getModel(defaultModelReference.provider, defaultModelReference.model);
  if (!model) throw new Error('Pi 模型目录缺少默认模型');
  return { model, models };
};
