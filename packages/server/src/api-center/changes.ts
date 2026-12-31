import {
  ApiDocumentError,
  compileApiSnapshot,
  browserApiHost as host,
  inspectApiDocument,
  selectApiDocument,
  type ApiDraft,
} from '@origamix/api-core';
import type {
  ApiChangeRequest,
  ApiCenterResponse,
  ApiCenterProject,
  ApiSnapshot,
} from '@origamix/shared';
import { editService, newService, stableId } from './edit-service';
import { copyPackage } from './transfer';
import { conflict, invalid } from '../errors';
import type { Source, Installation, State } from './storage';

type Preview = Omit<ApiCenterResponse['preview'], 'confirmation' | 'revision'>;
export type Candidate = Preview &
  (
    | { project: ApiCenterProject; archived: boolean; scenarios?: Source['scenarios'] }
    | { snapshot: ApiSnapshot }
  );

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
  services: [newService('main', '默认服务')],
});

const install = async (
  project: ApiCenterProject,
  change: Extract<ApiChangeRequest, { kind: 'install' }>,
  previous?: ApiSnapshot,
): Promise<Candidate> => {
  const { projectId, operationKeys, baseUrl } = change;
  const service = project.services.find((s) =>
    s.operations.some((o) => operationKeys.includes(o.operationKey)),
  );
  if (!service) throw invalid('请在同一服务中选择操作');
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
    name: service.name,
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
      contracts: selected.map(({ operationKey, contractDigest }) => ({
        operationKey,
        contractDigest,
      })),
    },
    operations: selected.map(({ pointer, revision, operationKey, contractDigest, modelIds }) => ({
      pointer,
      revision,
      operationKey,
      contractDigest,
      modelIds,
      apiId: stableId('api', [serviceId, operationKey]),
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
  if (
    (change.kind === 'import' || change.kind === 'copy') &&
    Buffer.byteLength(change.text) > 1048576
  )
    throw invalid('导入内容超过 1 MiB，请缩小范围');
  try {
    switch (change.kind) {
      case 'copy':
        return await copyPackage(project, change.text);
      case 'rename':
        return {
          project: { ...project, name: change.name.trim(), revision: project.revision + 1 },
          operations: [],
          warnings: ['项目名称改为 ' + change.name],
          archived: false,
        };
      case 'addService': {
        if (project.services.length >= 50) throw invalid('每个项目最多 50 个服务');
        const id = stableId('service', [project.apiProjectId, project.revision]);
        return {
          project: {
            ...project,
            revision: project.revision + 1,
            services: [...project.services, newService(id, change.name.trim())],
          },
          operations: [],
          warnings: ['新建服务 ' + change.name],
          archived: false,
        };
      }
      case 'edit':
        if (source?.scenarios.some((scene) => change.remove.includes(scene.operationKey)))
          throw conflict('请先移除所选接口下的场景');
        return await editService(project, change);
      case 'import':
        return await editService(project, change);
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
