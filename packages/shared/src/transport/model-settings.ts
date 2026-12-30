import { Type, type Static } from '@sinclair/typebox';
const name = Type.String({ minLength: 1, maxLength: 128 });
const custom = Type.Object(
  {
    name,
    baseUrl: Type.String({ minLength: 1, maxLength: 512 }),
    protocol: Type.Union([Type.Literal('openai-completions'), Type.Literal('openai-responses')]),
    label: Type.Optional(Type.String({ maxLength: 128 })),
    contextWindow: Type.Integer({ minimum: 4096, maximum: 2000000 }),
    maxTokens: Type.Integer({ minimum: 256, maximum: 200000 }),
    thinkingFormat: Type.Union([
      Type.Literal('openai'),
      Type.Literal('deepseek'),
      Type.Literal('qwen'),
    ]),
    vision: Type.Boolean(),
  },
  { additionalProperties: false },
);
export const ModelSettingsInputSchema = Type.Object(
  {
    provider: Type.String({ minLength: 1, maxLength: 100 }),
    model: name,
    activate: Type.Optional(Type.Boolean()),
    apiKey: Type.Optional(Type.String({ maxLength: 4096 })),
    reuse: Type.Optional(name),
    remove: Type.Optional(Type.Boolean()),
    confirmStop: Type.Optional(Type.Boolean()),
    custom: Type.Optional(custom),
    discover: Type.Optional(Type.Boolean()),
    draft: Type.Optional(Type.Boolean()),
    create: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type ModelSettingsInput = Static<typeof ModelSettingsInputSchema>;
export interface ModelSettings {
  provider: string;
  model: string;
  hasApiKey: boolean;
}
export interface ModelProviderOption {
  id: string;
  name: string;
  models: readonly {
    id: string;
    name: string;
    hasApiKey?: boolean;
    dedicatedKey?: boolean;
    active?: boolean;
    custom?: Static<typeof custom>;
    pending?: boolean;
  }[];
}
