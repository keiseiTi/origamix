import { Type, type Static } from '@sinclair/typebox';
export const ModelSettingsInputSchema = Type.Object(
  {
    provider: Type.String({ minLength: 1, maxLength: 100 }),
    model: Type.String({ minLength: 1, maxLength: 128 }),
    apiKey: Type.Optional(Type.String({ maxLength: 4096 })),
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
  models: readonly { id: string; name: string }[];
}
