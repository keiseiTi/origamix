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
  document: ProjectApiDocument | ProjectCalls,
) => {
  const references: ApiReferences = new Map();
  const application = manifest.application;
  if (!application) return references;
  const { loginApiId, refreshApiId, logoutApiId, userApiId } = application.auth;
  const ids = new Set(document.operations.map((o) => o.apiId));
  for (const [field, id] of Object.entries({ loginApiId, refreshApiId, logoutApiId, userApiId })) {
    if (!id) continue;
    if (!ids.has(id)) throw invalid('认证接口不存在：' + id + ' · application.auth.' + field);
    if ('bindings' in document) {
      const op = document.operations.find((o) => o.apiId === id);
      if (!document.services.some((s) => s.serviceId === op?.serviceId && s.auth === 'inherit'))
        throw invalid('认证接口需要明确允许继承应用认证：' + field);
    }
    references.set(id, 'application.auth.' + field);
  }
  if (application.onInit && 'bindings' in document)
    checkFlowCalls(document.bindings, application.onInit.flow);
  for (const node of Object.values(application.onInit?.flow.nodes ?? {})) {
    if (node.type !== 'interfaceRequest' || typeof node.props.apiId !== 'string') continue;
    if (!ids.has(node.props.apiId))
      throw invalid('初始化接口不存在：' + node.props.apiId + ' · ' + node.id);
    references.set(node.props.apiId, 'application.onInit.' + node.id);
  }
  return references;
};

// Only referenced services must share an environment. The catalog can contain unfinished imports.
export const deliveryEnvironments = (
  document: ProjectApiDocument | ProjectCalls,
  references: ApiReferences,
) => {
  let environments = document.environments.map((e) => e.environmentId);
  const operations = new Map(document.operations.map((o) => [o.apiId, o]));
  const services = new Map(document.services.map((s) => [s.serviceId, s]));
  const required = new Set<string>();
  for (const [apiId, location] of references) {
    const op = operations.get(apiId);
    const service = op && services.get(op.serviceId);
    if (!service) throw invalid(location + ' · 项目 API 不存在：' + apiId);
    if (required.has(service.serviceId)) continue;
    required.add(service.serviceId);
    const configured = new Set(service.endpoints.map((e) => e.environmentId));
    environments = environments.filter((id) => configured.has(id));
    if (!environments.length)
      throw invalid(
        location +
          ' · ' +
          apiId +
          ' · origamix.api.json 中服务缺少共同可用环境：' +
          [...required].join('、'),
      );
  }
  if (references.size && !('bindings' in document))
    throw invalid('请先在项目接口中关联并重新绑定旧接口：' + [...references.keys()].join('、'));
  return environments;
};

export const checkPageAssets = (
  manifest: ProjectManifest,
  document: ProjectApiDocument | ProjectCalls,
  schema: OrigamixPageSchema,
  slug: string,
  references: ApiReferences,
) => {
  if (manifest.projectId !== document.projectId) throw invalid('项目资产归属不一致');
  const available = new Set(document.operations.map((op) => op.apiId));
  for (const [flowId, flow] of Object.entries(schema.flows)) {
    if ('bindings' in document) checkFlowCalls(document.bindings, flow, flowId);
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
