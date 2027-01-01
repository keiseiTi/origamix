import {
  ApiCenterProjectSchema,
  ApiSnapshotSchema,
  ApiScenarioSchema,
  type ApiScenario,
  type ApiChangeRequest,
  type ApiCenterProject,
  type ApiCenterResponse,
  type ApiSnapshot,
} from '@origamix/shared';
import { checkLayout } from './edit-service';
import { inspectApiDocument } from '@origamix/api-core';
import { Type } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
import { invalid } from '../errors';
import type { ApiAssetAccess } from '../actor';

export type Receipt = ApiCenterResponse['saved'];
export type HistoryEntry = { actor: string; digest: string; receipt: Receipt };
export type Source = {
  createdBy: string;
  scenarios: ApiScenario[];
  project: ApiCenterProject;
  archived: boolean;
  history: HistoryEntry[];
};
export type Installation = { snapshot: ApiSnapshot; history: HistoryEntry[] };
export type Scope = {
  operation?: ApiChangeRequest['kind'];
  apiProjectId?: string;
  projectId?: string;
  includeScenarios?: boolean;
  action: 'create' | 'read' | 'detach' | keyof ApiAssetAccess;
};
export type Inspection = {
  references: ApiCenterResponse['references'];
  digest: string;
};
export type State = {
  source?: Source;
  installation?: Installation;
  inspect?: () => Promise<Inspection>;
};
export type Update<T> = State & { result: T };
export interface ApiStore {
  list(): Promise<ApiCenterResponse['list']>;
  run<T>(scope: Scope, action: (state: State) => Promise<Update<T>>): Promise<T>;
}

export const fullAccess: ApiAssetAccess = {
  use: true,
  edit: true,
  install: true,
  manage: true,
  export: true,
};

export const summary = ({ project, archived }: Source, access: ApiAssetAccess) => {
  const { name, apiProjectId, revision } = project;
  return { name, apiProjectId, revision, archived, access };
};

const strict = { additionalProperties: false };
const history = Type.Array(
  Type.Object(
    {
      actor: Type.String(),
      digest: Type.String({ pattern: '^[a-f0-9]{64}$' }),
      receipt: Type.Object(
        { id: Type.String(), requestId: Type.String(), revision: Type.Integer({ minimum: 1 }) },
        strict,
      ),
    },
    strict,
  ),
);
const sourceSchema = Type.Object(
  {
    scenarios: Type.Array(ApiScenarioSchema),
    project: ApiCenterProjectSchema,
    createdBy: Type.String(),
    archived: Type.Boolean(),
    history,
  },
  strict,
);
const installationSchema = Type.Object({ snapshot: ApiSnapshotSchema, history }, strict);

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    throw invalid('API 数据损坏，请恢复后重试');
  }
};

// A structurally valid envelope may still point at a different operation after a file edit.
const checkPointers = (value: ApiSnapshot | ApiCenterProject) => {
  for (const service of value.services) {
    try {
      const { operations, modelPointers } = inspectApiDocument(service.document);
      const models = new Set(modelPointers);
      if (
        service.operations.every((op) => operations.has(op.pointer)) &&
        service.models.every((model) => models.has(model.pointer))
      )
        continue;
    } catch {
      /* Keep the file unchanged. */
    }
    throw invalid('API 规范与操作或模型索引不匹配');
  }
};

export const readSource = (text: string, id: string, workspaceId: string): Source => {
  const source = parse(text);
  if (
    !Check(sourceSchema, source) ||
    source.project.apiProjectId !== id ||
    source.project.workspaceId !== workspaceId ||
    source.scenarios.some((item) => item.workspaceId !== workspaceId || item.apiProjectId !== id)
  )
    throw invalid('API 项目格式或身份不匹配');
  const keys = new Set<string>();
  for (const service of source.project.services) {
    checkLayout(service);
    if (keys.has(service.serviceId)) throw invalid('服务标识重复');
    keys.add(service.serviceId);
    for (const op of service.operations) {
      if (keys.has(op.operationKey)) throw invalid('操作标识重复');
      keys.add(op.operationKey);
    }
  }
  checkPointers(source.project);
  return source;
};
export const readInstallation = (text: string, projectId: string): Installation => {
  const value = parse(text);
  if (!Check(installationSchema, value) || value.snapshot.projectId !== projectId)
    throw invalid('应用接口快照格式或身份不匹配');
  checkPointers(value.snapshot);
  return value;
};
export const encode = (record: Source | Installation) => {
  const text = JSON.stringify(record);
  if (Buffer.byteLength(text) > 2 * 1024 * 1024) throw invalid('API 资产超过 2 MiB，请缩小范围');
  return text;
};
