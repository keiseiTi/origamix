import type { ModelProviderOption, ModelSettings, ModelSettingsInput } from '@origamix/shared';

import { readRequest, request } from './request';

type ModelConfiguration = {
  settings: ModelSettings;
  providers: readonly (ModelProviderOption & { hasApiKey: boolean })[];
};

export const getModelSettings = (): Promise<ModelConfiguration> =>
  readRequest('/settings/model/get');
export const testModelSettings = (input: ModelSettingsInput): Promise<{ ok: boolean }> =>
  request('/settings/model/test', input);
export const saveModelSettings = (input: ModelSettingsInput): Promise<{ hasApiKey: boolean }> =>
  request('/settings/model/save', input);
