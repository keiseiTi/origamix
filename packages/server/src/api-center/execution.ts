import { compileInstallation } from '@origamix/api-core';
import {
  apiCallIssue,
  resultUsages,
  responseFields,
  type ApiSnapshot,
  type ApiBindingDescription,
  type PageFlow,
} from '@origamix/shared';
import { invalid } from '../errors';

export const compileProjectApi = async (snapshot?: ApiSnapshot) => {
  if (!snapshot) return;
  try {
    const { bindings, manifest } = await compileInstallation(snapshot);
    return { ...manifest, bindings, snapshot };
  } catch {
    throw invalid('应用接口与已安装的契约不一致，请检查快照');
  }
};
export type ProjectCalls = NonNullable<Awaited<ReturnType<typeof compileProjectApi>>>;

export const summarizeApi = (api?: ProjectCalls) =>
  api?.snapshot.services.map(({ name, serviceId, operations }) => ({
    name,
    serviceId,
    count: operations.length,
  })) ?? [];

// Never expose source documents, credentials, addresses or examples to the model.
export const agentBindings = async (snapshot: ApiSnapshot) => {
  const api = await compileProjectApi(snapshot);
  if (!api) throw invalid('项目接口缺失');
  return { services: summarizeApi(api), operations: api.bindings.operations };
};

export const checkFlowCalls = (
  bindings: ApiBindingDescription,
  flow: PageFlow,
  flowId?: string,
) => {
  for (const { type, props, id: nodeId } of Object.values(flow.nodes)) {
    if (type !== 'interfaceRequest' || !('apiId' in props)) continue;
    const issue = apiCallIssue(
      props,
      flowId === undefined
        ? { scope: 'initialization', nodeId }
        : { scope: 'page', flowId, nodeId },
      bindings,
    );
    if (issue) throw invalid(issue.pointer + ' · ' + issue.message);
    const op = bindings.operations.find((item) => item.apiId === props.apiId)!;
    const fields = responseFields(op);
    if (!fields.size) continue;
    for (const usage of resultUsages(flow, nodeId)) {
      const root = usage.path.split('.')[0]!;
      if (!fields.has(usage.path) && fields.get(root) !== 'array' && fields.get(root) !== 'unknown')
        throw invalid(
          (flowId ?? 'onInit') +
            ' · ' +
            usage.nodeId +
            ' 引用了失效字段 result.' +
            nodeId +
            '.data.' +
            usage.path,
        );
    }
  }
};

// The editable copy has no cloud linkage or receipts. The browser imports only the execution file.
export const deliveryFiles = (api: ProjectCalls) => {
  const { version, projectId, snapshotId, revision, operations } = api;
  const services = api.services.map((service) => ({
    ...service,
    endpoints: service.endpoints.filter((e) => e.environmentId !== 'preview'),
  }));
  if (services.some((service) => !service.endpoints.some((e) => e.environmentId === 'default')))
    throw invalid('请先配置正式环境的服务地址');
  const snapshot = {
    ...api.snapshot,
    services: api.snapshot.services.map((service) => {
      const copy = { ...service };
      delete copy.source;
      copy.endpoints = copy.endpoints.filter((e) => e.environmentId !== 'preview');
      return copy;
    }),
  };
  const files = [
    { path: 'origamix.contracts.json', text: JSON.stringify({ snapshot, history: [] }) + '\n' },
    {
      path: 'origamix.requests.json',
      text:
        JSON.stringify({ version, projectId, snapshotId, revision, services, operations }) + '\n',
    },
  ];
  for (const file of files)
    if (Buffer.byteLength(file.text) > 2 * 1024 * 1024)
      throw invalid(file.path + ' 超过 2 MiB，请缩小接口范围');
  return files;
};
