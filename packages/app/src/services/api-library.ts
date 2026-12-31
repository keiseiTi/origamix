import {
  checkApiCenterResponse as checked,
  type ApiExportRequest,
  type ApiChangeRequest,
  type ScenarioEdit,
  type ScenarioScope,
} from '@origamix/shared';
import type { HttpClient } from './request';

export type ReceiptScope = { projectId: string } | { apiProjectId: string } | { creation: true };

export const createApiLibrary = ({ readRequest, request }: HttpClient) => ({
  scenarios: async (scope: ScenarioScope) =>
    checked('scenarios', await readRequest('/api-center/scenarios', scope)),
  scenario: async (scope: ScenarioScope & { scenarioId: string; revision: number }) => {
    const item = checked('scenario', await readRequest('/api-center/scenario', scope));
    if (
      item.apiProjectId !== scope.apiProjectId ||
      item.serviceId !== scope.serviceId ||
      item.operationKey !== scope.operationKey ||
      item.scenarioId !== scope.scenarioId ||
      item.revision !== scope.revision
    )
      throw new Error('场景版本或归属不符');
    return item;
  },
  editScenario: async (edit: ScenarioEdit) =>
    checked('saved', await request('/api-center/scenario/edit', edit)),
  export: async (input: ApiExportRequest) =>
    checked('export', await readRequest('/api-center/export', input)),
  list: async () => checked('list', await readRequest('/api-center/list')),
  read: async (apiProjectId: string) => {
    const result = checked('read', await readRequest('/api-center/read', { apiProjectId }));
    if (result.project.apiProjectId !== apiProjectId) throw new Error('API 项目不匹配');
    return result;
  },
  references: async (projectId: string, snapshotId: string) =>
    checked('references', await readRequest('/projects/api/references', { projectId, snapshotId })),
  installed: async (projectId: string) => {
    const snapshot = checked(
      'installed',
      await readRequest('/projects/api/installed', { projectId }),
    );
    if (snapshot && snapshot.projectId !== projectId) throw new Error('应用接口不匹配');
    return snapshot;
  },
  create: async (name: string, requestId: string) =>
    checked('saved', await request('/api-center/create', { name, requestId })),
  preview: async (change: ApiChangeRequest) =>
    checked('preview', await readRequest('/api-center/preview', { change })),
  confirm: async (change: ApiChangeRequest, confirmation: string, requestId: string) =>
    checked('saved', await request('/api-center/confirm', { change, confirmation, requestId })),
  receipt: async (scope: ReceiptScope, requestId: string) =>
    checked('receipt', await readRequest('/api-center/receipt', { scope, requestId })),
});
