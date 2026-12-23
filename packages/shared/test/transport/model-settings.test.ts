import { expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { ModelSettingsInputSchema } from '@/transport/model-settings';

it('accepts model selections but never client-controlled endpoints, scopes or master keys', () => {
  const request = {
    provider: 'qwen-token-plan-cn',
    model: 'deepseek-v3.2',
    apiKey: 'fake',
  };
  expect(Value.Check(ModelSettingsInputSchema, request)).toBe(true);
  for (const field of ['baseURL', 'scope', 'masterKey', 'credentialRef']) {
    expect(Value.Check(ModelSettingsInputSchema, { ...request, [field]: 'other' })).toBe(false);
  }
});
