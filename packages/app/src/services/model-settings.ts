import type { ModelProviderOption, ModelSettings, ModelSettingsInput } from '@origamix/shared';

import { type HttpClient } from './request';

type ModelConfiguration = {
  unavailable?: boolean;
  settings: ModelSettings;
  providers: readonly (ModelProviderOption & { hasApiKey: boolean })[];
};

export const createModelSettingsService = (client: HttpClient) => {
  const { readRequest, request } = client;
  const getModelSettings = (): Promise<ModelConfiguration> => readRequest('/settings/model/get');
  const testModelSettings = (
    input: ModelSettingsInput,
  ): Promise<{ ok: boolean; models?: string[] }> => request('/settings/model/test', input);
  const saveModelSettings = (input: ModelSettingsInput): Promise<{ hasApiKey: boolean }> =>
    request('/settings/model/save', input);

  return { getModelSettings, testModelSettings, saveModelSettings };
};
