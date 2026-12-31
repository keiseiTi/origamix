import {
  emptyProjectApi,
  isProjectApiDocument,
  isFlowNodeProps,
  materialKey,
  resolvePageMaterials,
  type ProjectApiDocument,
  type ProjectManifest,
  type MaterialImport,
  type OrigamixPageSchema,
} from '@origamix/shared';
import { checkFlowCalls, type ProjectCalls } from '../../api-center/execution';
import { conflict, invalid, notFound } from '../../errors';

export const readApiDocument = (projectId: string, value: unknown) => {
  if (value === undefined) return emptyProjectApi(projectId);
  if (!isProjectApiDocument(value) || value.projectId !== projectId || !value.revision)
    throw invalid('项目 API 文档无效或归属不一致');
  return value;
};
export const reviseApiDocument = (current: ProjectApiDocument, input: ProjectApiDocument) => {
  if (!isProjectApiDocument(input) || input.projectId !== current.projectId)
    throw invalid('请检查项目 API 的归属、重名、路径和服务引用');
  if (input.revision !== current.revision || input.revision === Number.MAX_SAFE_INTEGER)
    throw conflict('项目 API 修订号已变化，请重新读取');
  return { ...input, revision: current.revision + 1 };
};

export type AssetRequest = { projectId: string; apiIds: string[]; materials: MaterialImport[] };
export const resolveProjectAssets = (
  manifest: ProjectManifest,
  document: ProjectApiDocument,
  request: AssetRequest,
) => {
  if (manifest.projectId !== request.projectId || document.projectId !== request.projectId)
    throw invalid('项目资产归属不一致');
  const operations = new Map(document.operations.map((o) => [o.apiId, o]));
  const versions = new Map(manifest.installedMaterials?.map((item) => [materialKey(item), item]));
  const apis = request.apiIds.map((id) => {
    const operation = operations.get(id);
    if (!operation) throw notFound('项目 API 不存在：' + id);
    return operation;
  });
  const materials = request.materials.map((ref) => {
    const item = versions.get(materialKey(ref));
    if (!item) throw notFound('项目物料不存在：' + materialKey(ref));
    return item;
  });
  const ids = new Set(apis.map((o) => o.serviceId));
  const services = document.services.filter((s) => ids.has(s.serviceId));
  return {
    projectId: manifest.projectId,
    revision: document.revision,
    environments: document.environments,
    services,
    operations: apis,
    materials,
  };
};

export type ApiReferences = Map<string, string>;
export const checkApplicationApis = (
  manifest: ProjectManifest,
  document: ProjectCalls | undefined,
) => {
  const references: ApiReferences = new Map();
  const application = manifest.application;
  if (!application) return references;
  const { loginApiId, refreshApiId, logoutApiId, userApiId } = application.auth;
  const ids = new Set(document?.operations.map((o) => o.apiId));
  for (const [field, id] of Object.entries({ loginApiId, refreshApiId, logoutApiId, userApiId })) {
    if (!id) continue;
    if (!ids.has(id)) throw invalid('认证接口不存在：' + id + ' · application.auth.' + field);
    if (document) {
      const op = document.operations.find((o) => o.apiId === id);
      if (!document.services.some((s) => s.serviceId === op?.serviceId && s.auth === 'inherit'))
        throw invalid('认证接口需要明确允许继承应用认证：' + field);
    }
    references.set(id, 'application.auth.' + field);
  }
  if (application.onInit && document) checkFlowCalls(document.bindings, application.onInit.flow);
  for (const node of Object.values(application.onInit?.flow.nodes ?? {})) {
    if (node.type !== 'interfaceRequest') continue;
    if (!isFlowNodeProps('interfaceRequest', node.props))
      throw invalid('初始化接口节点配置无效：' + node.id);
    if (!('apiId' in node.props)) continue;
    if (!ids.has(node.props.apiId))
      throw invalid('初始化接口不存在：' + node.props.apiId + ' · ' + node.id);
    references.set(node.props.apiId, 'application.onInit.' + node.id);
  }
  return references;
};

export const deliveryEnvironments = (
  document: ProjectCalls | undefined,
  references: ApiReferences,
) => {
  if (!document) return [];
  for (const [apiId, location] of references) {
    const operation = document.operations.find((item) => item.apiId === apiId);
    const service = document.services.find((item) => item.serviceId === operation?.serviceId);
    if (!service?.endpoints.some((endpoint) => endpoint.environmentId === 'default'))
      throw invalid(location + ' · 正式环境缺少服务地址：' + apiId);
  }
  return ['default'];
};

// The editable canvas also contains node properties. Validate them even when a flow was replaced.
const checkCanvasRequests = (schema: OrigamixPageSchema, slug: string) => {
  for (const graph of Object.values(schema.extensions.flowGraph ?? {})) {
    if (!graph || typeof graph !== 'object' || !('nodes' in graph) || !Array.isArray(graph.nodes))
      continue;
    for (const node of graph.nodes) {
      if (node?.type !== 'interfaceRequest') continue;
      const props = { ...node.properties };
      // LogicFlow stores presentation dimensions alongside the executable properties.
      delete props.width;
      delete props.height;
      if (!isFlowNodeProps('interfaceRequest', props))
        throw invalid('页面 ' + slug + ' 的流程画布含无效的接口配置，请重新保存流程');
    }
  }
};

export const checkPageAssets = (
  manifest: ProjectManifest,
  document: ProjectCalls | undefined,
  schema: OrigamixPageSchema,
  slug: string,
  references: ApiReferences,
) => {
  if (document && manifest.projectId !== document.projectId) throw invalid('项目资产归属不一致');
  checkCanvasRequests(schema, slug);
  const available = new Set(document?.operations.map((op) => op.apiId));
  for (const [flowId, flow] of Object.entries(schema.flows)) {
    if (document) checkFlowCalls(document.bindings, flow, flowId);
    for (const { id, type, props } of Object.values(flow.nodes)) {
      if (type !== 'interfaceRequest') continue;
      if (!isFlowNodeProps('interfaceRequest', props))
        throw invalid('页面 ' + slug + ' 的 API 绑定无效');
      if (!('apiId' in props)) continue;

      const location =
        'src/' +
        manifest.pageDirectory +
        '/' +
        slug +
        '/schema.json · flows.' +
        flowId +
        '.nodes.' +
        id;
      if (!available.has(props.apiId))
        throw invalid(location + ' · 项目 API 不存在：' + props.apiId);
      references.set(props.apiId, location);
    }
  }
  try {
    resolvePageMaterials(schema, manifest.installedMaterials ?? []);
  } catch (reason) {
    throw invalid(
      '页面 ' +
        slug +
        ' 的项目依赖异常：' +
        (reason instanceof Error ? reason.message : '解析失败'),
    );
  }
};
