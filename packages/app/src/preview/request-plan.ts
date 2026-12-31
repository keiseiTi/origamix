import { compileInstallation, responseSamples } from '@origamix/api-core';
import {
  equalJson,
  type ApiCenterResponse,
  type ApiSnapshot,
  type ApiExecutionManifest,
  type ScenarioScope,
} from '@origamix/shared';
import type { BackendServices } from '@/services/backend';
import type { RequestPlan } from './request-session';

export type Choice = {
  scope?: ScenarioScope;
  items: ApiCenterResponse['scenarios'];
  unavailable?: boolean;
};
export const operationSource = (snapshot: ApiSnapshot, apiId: string) => {
  const service = snapshot.services.find((s) => s.operations.some((o) => o.apiId === apiId));
  const operation = service?.operations.find((o) => o.apiId === apiId);
  if (!service || !operation) throw new Error('项目接口不存在');
  return { service, operation };
};

export const allowsHttp = (mode: RequestPlan['mode'], selection?: string) =>
  mode === 'real' || (mode === 'mixed' && selection === 'http');

type Selection = {
  api?: ApiExecutionManifest;
  mode: RequestPlan['mode'];
  choices: Record<string, Choice>;
  selected: Record<string, string>;
};

// Recheck what the user saw, including endpoints, before authorizing any traffic.
export const prepareRequestPlan = async (
  library: Pick<BackendServices['apiLibrary'], 'installed' | 'scenario'>,
  { api, mode, choices, selected }: Selection,
): Promise<RequestPlan> => {
  if (!api) return { mode, routes: [] };
  const installed = await library.installed(api.projectId);
  if (
    !installed ||
    installed.snapshotId !== api.snapshotId ||
    !equalJson((await compileInstallation(installed)).manifest, api)
  )
    throw new Error('快照已变化，请重新打开预览');

  const routes: RequestPlan['routes'] = [];
  for (const { apiId, contractDigest, responses } of api.operations) {
    const selection = selected[apiId];
    if (allowsHttp(mode, selection)) {
      routes.push({ apiId, contractDigest, target: 'http' });
      continue;
    }
    if (!selection) continue;

    const { service, operation } = operationSource(installed, apiId);
    if (operation.contractDigest !== contractDigest) throw new Error('接口已变化，请刷新');
    if (selection === 'model') {
      const sample = responseSamples(service.document, operation.pointer);
      const branch = responses.find((r) => r.status.startsWith('2') || r.status === 'default');
      if (!branch) throw new Error('未声明成功响应，无法合成');
      const target = sample.generate('model', Number(branch.status) || 200, branch.mediaType);
      sample.check(target);
      routes.push({ apiId, contractDigest, target });
      continue;
    }
    const choice = choices[apiId];
    const item = choice?.items.find((entry) => entry.scenarioId === selection && entry.valid);
    if (!item || !choice?.scope) throw new Error('场景不可用，请重新选择');
    const scene = await library.scenario({
      ...choice.scope,
      scenarioId: item.scenarioId,
      revision: item.revision,
    });
    if (
      !service.source?.contracts.some(
        (item) =>
          item.operationKey === operation.operationKey &&
          item.contractDigest === scene.contractDigest,
      )
    )
      throw new Error('契约已变化，请重新选择');
    routes.push({ apiId, contractDigest, target: scene.outcome });
  }
  return { mode, routes };
};
