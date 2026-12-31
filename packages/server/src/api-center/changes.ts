import { ApiDocumentError } from '@origamix/api-core';
import { install, upgrade, removeCopy } from './upgrade';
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
    | { snapshot: ApiSnapshot; digest?: string }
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

export const prepareChange = async (change: ApiChangeRequest, state: State): Promise<Candidate> => {
  const { source, installation } = state;
  if (
    'installedRevision' in change &&
    change.installedRevision !== (installation?.snapshot.revision ?? 0)
  )
    throw conflict('应用接口版本已变化，请刷新');
  if (change.kind === 'remove') return removeCopy(state, change);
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
      case 'upgrade':
        return await upgrade(project, state, change);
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
