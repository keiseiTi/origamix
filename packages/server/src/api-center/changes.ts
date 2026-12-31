import {
  ApiDocumentError,
  compileApiSnapshot,
  browserApiHost as host,
  inspectApiDocument,
  parseApiDocument,
  selectApiDocument,
  type ApiDraft,
} from '@origamix/api-core';
import type {
  ApiChangeRequest,
  ApiCenterResponse,
  ApiCenterProject,
  ApiSnapshot,
} from '@origamix/shared';
import { hashJson } from '../infrastructure/json-hash';
import { conflict, invalid } from '../errors';
import type { Source, Installation, State } from './storage';

const target = (baseUrl: string) => ({
  auth: 'none' as const,
  endpoints: [{ environmentId: 'default', baseUrl }],
  responsePolicy: {},
});
export const stableId = (prefix: string, parts: unknown[]) =>
  prefix + '_' + hashJson(parts).slice(0, 32);
type Preview = Omit<ApiCenterResponse['preview'], 'confirmation' | 'revision'>;
export type Candidate = Preview &
  ({ project: ApiCenterProject; archived: boolean } | { snapshot: ApiSnapshot });

export const emptyProject = (
  workspaceId: string,
  apiProjectId: string,
  name: string,
): ApiCenterProject => ({
  version: 1,
  workspaceId,
  apiProjectId,
  name,
  revision: 1,
  services: [
    {
      serviceId: 'main',
      name: '默认服务',
      models: [],
      operations: [],
      document: { openapi: '3.2.1', info: { title: name, version: '1' }, paths: {} },
    },
  ],
});

// A whole-document import updates the default service. Never infer deletion from a partial file.
const importDocument = async (project: ApiCenterProject, text: string): Promise<Candidate> => {
  const { document, operations, modelPointers, diagnostics } = parseApiDocument(text);
  if (!operations.size || operations.size > 200) throw invalid('请导入包含 1 到 200 个操作的文档');
  if (diagnostics.length) throw invalid(diagnostics[0].pointer + ' ' + diagnostics[0].message);
  const previous = project.services[0];
  if (previous.operations.some((op) => !operations.has(op.pointer)))
    throw conflict('文档缺少已有操作，不能自动删除。请补齐文档或新建 API 项目');
  const revision = project.revision + 1;
  const models = modelPointers.map((pointer) => ({
    pointer,
    revision,
    modelId: stableId('model', [project.apiProjectId, pointer]),
  }));
  const selected = [...operations.keys()].map((pointer) => {
    const operationKey = stableId('op', [project.apiProjectId, pointer]);
    return { pointer, revision, operationKey, apiId: operationKey };
  });
  const service = { serviceId: previous.serviceId, name: previous.name, models, document };
  const compiled = await compileApiSnapshot(
    {
      version: 1,
      projectId: 'project_preview',
      snapshotId: project.apiProjectId,
      revision,
      services: [{ ...service, ...target('/'), operations: selected }],
    },
    host,
  );
  const indexed = compiled.snapshot.services[0].operations.map(
    ({ pointer, revision, operationKey, contractDigest, modelIds }) => ({
      pointer,
      revision,
      operationKey,
      contractDigest,
      modelIds,
    }),
  );
  const prior = new Map(previous.operations.map((op) => [op.operationKey, op.contractDigest]));
  const changed = indexed.filter(
    (op) => prior.has(op.operationKey) && prior.get(op.operationKey) !== op.contractDigest,
  );
  const warnings = [
    '新增 ' +
      (indexed.length - prior.size) +
      ' 个接口，调用契约变化 ' +
      changed.length +
      ' 个。已有应用保留原版本。',
    ...compiled.diagnostics.map((d) => d.pointer + ' ' + d.message),
  ];
  return {
    project: { ...project, revision, services: [{ ...service, operations: indexed }] },
    archived: false,
    operations: compiled.bindings.operations,
    warnings,
  };
};

const install = async (
  project: ApiCenterProject,
  change: Extract<ApiChangeRequest, { kind: 'install' }>,
  previous?: ApiSnapshot,
): Promise<Candidate> => {
  const { projectId, operationKeys, baseUrl } = change;
  const service = project.services[0];
  const selected = service.operations.filter((op) => operationKeys.includes(op.operationKey));
  if (!selected.length || selected.length !== operationKeys.length)
    throw invalid('请选择当前服务中的接口');
  const services = previous?.services ?? [];
  const linked = services.filter((s) => s.source?.apiProjectId === project.apiProjectId);
  if (linked.some((s) => s.operations.some((op) => operationKeys.includes(op.operationKey))))
    throw conflict('已有相同来源的接口，请取消重复选择');
  const { operations } = inspectApiDocument(service.document);
  const document = selectApiDocument(
    service.document,
    selected.map(({ pointer }) => {
      const op = operations.get(pointer);
      if (!op) throw invalid('所选操作已不存在');
      return op;
    }),
  );
  const revision = change.installedRevision + 1;
  const serviceId = stableId('service', [projectId, project.apiProjectId, revision]);
  const copy = {
    serviceId,
    name: project.name,
    document,
    auth: change.auth ?? ('none' as const),
    responsePolicy: change.responsePolicy ?? {},
    endpoints: [
      { environmentId: 'default', baseUrl },
      ...(change.previewUrl ? [{ environmentId: 'preview', baseUrl: change.previewUrl }] : []),
    ],
    source: {
      workspaceId: project.workspaceId,
      apiProjectId: project.apiProjectId,
      serviceId: service.serviceId,
      revision: project.revision,
    },
    operations: selected.map((op) => ({
      ...op,
      apiId: stableId('api', [serviceId, op.operationKey]),
    })),
    models: service.models.filter((model) =>
      selected.some((op) => op.modelIds.includes(model.modelId)),
    ),
  };
  const draft: ApiDraft = {
    version: 1,
    projectId,
    snapshotId: stableId('snapshot', [projectId, revision]),
    revision,
    services: [...services, copy],
  };
  const { snapshot, bindings } = await compileApiSnapshot(draft, host);
  const installed = bindings.operations.filter((op) => op.serviceId === serviceId);
  const blocked = installed.find((op) => !op.capabilities.execute.supported)?.capabilities.execute;
  if (blocked && !blocked.supported) throw invalid(blocked.pointer + ' ' + blocked.message);
  return {
    snapshot,
    operations: installed,
    warnings: [
      '构建地址 ' + baseUrl,
      '预览地址 ' + (change.previewUrl ?? baseUrl),
      change.auth === 'inherit'
        ? '这些地址将继承应用业务认证，请核对目标服务。'
        : '不继承应用认证。',
    ],
  };
};

const detach = (installation: Installation | undefined, serviceId: string): Candidate => {
  const snapshot = structuredClone(installation?.snapshot);
  const service = snapshot?.services.find((s) => s.serviceId === serviceId);
  if (!snapshot || !service?.source) throw conflict('未找到已关联的服务');
  delete service.source;
  snapshot.revision++;
  snapshot.snapshotId = stableId('snapshot', [snapshot.projectId, snapshot.revision]);
  return {
    snapshot,
    operations: [],
    warnings: ['保留 ' + service.name + ' 的本地副本，停止与来源同步。'],
  };
};

const currentSource = (source: Source | undefined, revision: number) => {
  if (!source || source.archived || source.project.revision !== revision)
    throw conflict('API 项目已归档或版本已变化，请刷新');
  return source.project;
};

export const prepareChange = async (
  change: ApiChangeRequest,
  { source, installation }: State,
): Promise<Candidate> => {
  if (
    'installedRevision' in change &&
    change.installedRevision !== (installation?.snapshot.revision ?? 0)
  )
    throw conflict('应用接口版本已变化，请刷新');
  if (change.kind === 'detach') return detach(installation, change.serviceId);
  const project = currentSource(source, change.revision);
  try {
    switch (change.kind) {
      case 'import':
        return await importDocument(project, change.text);
      case 'install':
        return await install(project, change, installation?.snapshot);
      case 'archive':
        return {
          project: { ...project, revision: project.revision + 1 },
          archived: true,
          operations: [],
          warnings: ['归档后不能再导入或关联，已有应用保留副本。'],
        };
    }
  } catch (error) {
    if (error instanceof ApiDocumentError) throw invalid(error.pointer + ' ' + error.message);
    throw error;
  }
};
