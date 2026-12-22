import type { ModelProviderOption, ModelSettings } from '@origamix/shared';
import { workbenchHost } from '@/lib/workbench-host';
import { readRequest, request } from './request';

type ModelConfiguration = {
  settings: ModelSettings;
  providers: readonly (ModelProviderOption & { hasApiKey: boolean })[];
};

export const getModelSettings = async (): Promise<ModelConfiguration> => {
  if (workbenchHost() === 'web') return readRequest('/settings/model/get');
  const desktop = window.api?.settings;
  if (!desktop) throw new Error('无法读取模型设置');
  const [settings, providers] = await Promise.all([
    desktop.getModel(),
    desktop.getModelProviders(),
  ]);
  return { settings, providers };
};

export const saveModelSettings = async (
  input: Omit<ModelSettings, 'hasApiKey'> & {
    apiKey?: string;
  },
): Promise<{ hasApiKey: boolean }> => {
  if (workbenchHost() === 'web') return request('/settings/model/save', input);
  const desktop = window.api?.settings;
  if (!desktop) throw new Error('无法保存模型设置');
  return desktop.saveModel(input);
};
