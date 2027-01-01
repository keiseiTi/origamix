import { inspectApiDocument, putOperation, removeOperation } from '@origamix/api-core';
import type { ApiCenterResponse, ApiCenterProject, ApiChangeRequest } from '@origamix/shared';

export type Service = ApiCenterProject['services'][number];
export type Edit = Extract<ApiChangeRequest, { kind: 'edit' }>;
export type Tab = {
  key: string;
  title: string;
  revision: number;
  kind: 'operation' | 'model' | 'settings';
  text: string;
  dirty: boolean;
  method: string;
  path: string;
  folder: string;
};
export type Workspace = {
  panel: string;
  query: string;
  folder: string;
  selected: string[];
  text: string;
  sourceName: string;
  tabs: Tab[];
  active: string;
};
export const emptyWorkspace = (): Workspace => ({
  panel: '',
  query: '',
  folder: '',
  selected: [],
  text: '',
  sourceName: '默认来源',
  tabs: [],
  active: '',
});
export type Context = {
  project: ApiCenterProject;
  service: Service;
  archived: boolean;
  access: ApiCenterResponse['list'][number]['access'];
  view: Workspace;
  patch: (value: Partial<Workspace>) => void;
  showApplication: (id: string) => void;
  preview: (change: ApiChangeRequest, tab?: string) => void;
};
export const pretty = (value: unknown) => JSON.stringify(value, null, 2);
export const editService = ({ project, service }: Context): Edit => ({
  kind: 'edit',
  apiProjectId: project.apiProjectId,
  revision: project.revision,
  serviceId: service.serviceId,
  name: service.name,
  folders: service.folders,
  environments: service.environments,
  text: JSON.stringify(service.document),
  moves: [],
  remove: [],
});
export const modelsOf = (service: Service) => {
  const doc = service.document;
  const components = doc.components as { schemas?: Record<string, unknown> } | undefined;
  return (doc.swagger ? doc.definitions : components?.schemas) as
    Record<string, unknown> | undefined;
};
export const openTab = (context: Context, kind: Tab['kind'], key: string): Tab => {
  const { service, project } = context;
  const entry = service.operations.find((o) => o.operationKey === key);
  const op = entry && inspectApiDocument(service.document).operations.get(entry.pointer);
  const model = service.models.find((m) => m.modelId === key);
  const modelName = model?.pointer.split('/').at(-1)?.replaceAll('~1', '/').replaceAll('~0', '~');
  const path = kind === 'model' ? (modelName ?? '') : (op?.path ?? '/');
  const title =
    kind === 'settings'
      ? '服务与环境'
      : kind === 'model'
        ? (modelName ?? '新模型')
        : op
          ? op.method + ' ' + op.path
          : '新接口';
  let body: unknown = op?.definition ?? {
    summary: '',
    responses: { '200': { description: '成功' } },
  };
  if (kind === 'model')
    body = modelName ? modelsOf(service)?.[modelName] : { type: 'object', properties: {} };
  if (kind === 'settings')
    body = {
      name: service.name,
      environments: service.environments,
      folders: service.folders,
      document: service.document,
    };
  return {
    key,
    title,
    kind,
    revision: project.revision,
    dirty: false,
    method: op?.method ?? 'GET',
    path,
    folder: entry?.folder ?? context.view.folder,
    text: pretty(body),
  };
};
export const applyTab = (context: Context, tab: Tab) => {
  const { service, project } = context;
  if (tab.revision !== project.revision) throw new Error('先比较当前版本，再确认草稿基线');
  const change = editService(context);
  const body = JSON.parse(tab.text);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('请填写 JSON 对象');
  if (tab.kind === 'operation' && Array.isArray(body.tags)) body.tags = body.tags.filter(Boolean);
  if (tab.kind === 'settings') {
    const { name, folders, environments, document } = body;
    inspectApiDocument(document);
    return { ...change, name, folders, environments, text: JSON.stringify(document) };
  }
  const document = structuredClone(service.document);
  if (tab.kind === 'operation') {
    const prior = service.operations.find((o) => o.operationKey === tab.key);
    if (prior) removeOperation(document, prior.pointer);
    const pointer = putOperation(document, tab.path, tab.method, body);
    if (!inspectApiDocument(document).operations.has(pointer))
      throw new Error('当前规范不支持该方法');
    if (!prior && tab.folder) change.newFolder = tab.folder;
    if (prior) change.moves = [{ operationKey: tab.key, pointer, folder: tab.folder }];
  } else {
    if (!/^[a-zA-Z0-9_.-]+$/.test(tab.path)) throw new Error('请填写有效模型名称');
    const schemas = { ...modelsOf(service) };
    if (!service.models.some((m) => m.modelId === tab.key) && Object.hasOwn(schemas, tab.path))
      throw new Error('模型重名');
    if (document.swagger) document.definitions = { ...schemas, [tab.path]: body };
    else
      document.components = {
        ...(document.components as object),
        schemas: { ...schemas, [tab.path]: body },
      };
  }
  change.text = JSON.stringify(document);
  return change;
};

export const bulkEdit = (context: Context, folder: string, remove: boolean) => {
  const change = editService(context);
  const doc = structuredClone(context.service.document);
  for (const { operationKey, pointer } of context.service.operations) {
    if (!context.view.selected.includes(operationKey)) continue;
    if (remove) {
      change.remove.push(operationKey);
      removeOperation(doc, pointer);
    } else change.moves.push({ operationKey, pointer, folder });
  }
  change.text = JSON.stringify(doc);
  return change;
};
export const schemaFromSample = (value: unknown, depth = 0): unknown => {
  if (depth > 20) throw new Error('样例嵌套过深');
  if (Array.isArray(value))
    return { type: 'array', items: value.length ? schemaFromSample(value[0], depth + 1) : {} };
  if (value === null) return {};
  if (typeof value === 'object')
    return {
      type: 'object',
      properties: Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, schemaFromSample(v, depth + 1)]),
      ),
    };
  return { type: Number.isInteger(value) ? 'integer' : typeof value };
};
