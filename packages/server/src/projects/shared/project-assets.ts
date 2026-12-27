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

export const checkApplicationApis = (manifest: ProjectManifest, document: ProjectApiDocument) => {
  const application = manifest.application;
  if (!application) return;
  const { loginApiId, refreshApiId, logoutApiId, userApiId } = application.auth;
  const ids = new Set(document.operations.map((o) => o.apiId));
  for (const id of [loginApiId, refreshApiId, logoutApiId, userApiId]) {
    if (id && !ids.has(id)) throw invalid('认证接口不存在：' + id);
  }
  for (const node of Object.values(application.onInit?.flow.nodes ?? {})) {
    if (
      node.type === 'interfaceRequest' &&
      typeof node.props.apiId === 'string' &&
      !ids.has(node.props.apiId)
    )
      throw invalid('初始化接口不存在：' + node.props.apiId);
  }
};

export const checkPageAssets = (
  manifest: ProjectManifest,
  document: ProjectApiDocument,
  schema: OrigamixPageSchema,
  slug: string,
) => {
  const apiIds = new Set<string>();
  for (const flow of Object.values(schema.flows)) {
    for (const { type, props } of Object.values(flow.nodes)) {
      if (type !== 'interfaceRequest' || !('apiId' in props)) continue;
      if (!isFlowNodeProps('interfaceRequest', props) || !('apiId' in props))
        throw invalid('页面 ' + slug + ' 的 API 绑定无效');
      apiIds.add(props.apiId);
    }
  }
  try {
    resolvePageMaterials(schema, manifest.installedMaterials ?? []);
    resolveProjectAssets(manifest, document, {
      projectId: manifest.projectId,
      apiIds: [...apiIds],
      materials: [],
    });
  } catch (reason) {
    throw invalid(
      '页面 ' +
        slug +
        ' 的项目依赖异常：' +
        (reason instanceof Error ? reason.message : '解析失败'),
    );
  }
};
