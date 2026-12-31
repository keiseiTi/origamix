import {
  checkApiContent,
  browserApiHost,
  compileApiSnapshot,
  inspectApiDocument,
  mergeImport,
  parseApiDocument,
} from '@origamix/api-core';
import {
  ApiCenterProjectSchema,
  type ApiChangeRequest,
  type ApiCenterProject,
} from '@origamix/shared';
import { Check } from '@sinclair/typebox/value';
import { invalid } from '../errors';
import { hashJson } from '../infrastructure/json-hash';

export type Service = ApiCenterProject['services'][number];
type Entry = Service['operations'][number];
type Change = Extract<ApiChangeRequest, { kind: 'edit' | 'import' }>;
export const stableId = (prefix: string, parts: unknown[]) =>
  prefix + '_' + hashJson(parts).slice(0, 32);
export const newService = (serviceId: string, name: string): Service => ({
  serviceId,
  name,
  folders: [],
  environments: [],
  models: [],
  operations: [],
  document: { openapi: '3.2.1', info: { title: name, version: '1' }, paths: {} },
});

export const checkLayout = (service: Service) => {
  if (!Check(ApiCenterProjectSchema.properties.services.items, service))
    throw invalid('请检查服务名称、目录和环境格式');
  for (const folder of service.folders) {
    const segments = folder.split('/');
    if (
      segments.some(
        (part) => !part.trim() || part !== part.trim() || part === '.' || part === '..',
      ) ||
      (segments.length > 1 && !service.folders.includes(segments.slice(0, -1).join('/')))
    )
      throw invalid('目录需包含上级路径，且不能使用空名称');
  }
  if (service.operations.some((op) => op.folder && !service.folders.includes(op.folder)))
    throw invalid('请先移动目录中的操作');
  const names = new Set<string>();
  for (const { name, baseUrl } of service.environments) {
    if (names.has(name)) throw invalid('同一服务内环境名称不能重复');
    names.add(name);
    if (!URL.canParse(baseUrl)) throw invalid('请填写完整的服务地址');
    const url = new URL(baseUrl);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw invalid('环境仅支持无凭据、查询参数和片段的 HTTP(S) 地址');
  }
};

type Placement = { prior?: Entry; folder: string; origin?: Entry['origin'] };
export const indexService = async (
  project: ApiCenterProject,
  service: Service,
  placements: Map<string, Placement>,
) => {
  const { document, serviceId, name } = service;
  const { modelPointers, operations, diagnostics } = inspectApiDocument(document);
  if (diagnostics.length) throw invalid(diagnostics[0].pointer + ' ' + diagnostics[0].message);
  if (operations.size > 200) throw invalid('单个服务最多 200 个操作');
  checkApiContent(document);
  const revision = project.revision + 1;
  const identity = [project.apiProjectId, serviceId, revision];
  const models = modelPointers.map((pointer) => ({
    pointer,
    revision,
    modelId:
      service.models.find((m) => m.pointer === pointer)?.modelId ??
      stableId('model', [...identity, pointer]),
  }));
  const selected = [...operations.keys()].map((pointer) => {
    const operationKey =
      placements.get(pointer)?.prior?.operationKey ?? stableId('op', [...identity, pointer]);
    return { pointer, revision, operationKey, apiId: operationKey };
  });
  const compiled = await compileApiSnapshot(
    {
      version: 1,
      projectId: 'project_preview',
      snapshotId: project.apiProjectId,
      revision,
      services: [
        {
          document,
          name,
          serviceId,
          models,
          operations: selected,
          auth: 'none',
          responsePolicy: {},
          endpoints: [{ environmentId: 'default', baseUrl: '/' }],
        },
      ],
    },
    browserApiHost,
  );
  const unresolved = compiled.diagnostics.find((d) => d.code === 'UNRESOLVED_REFERENCE');
  if (unresolved) throw invalid(unresolved.pointer + ' ' + unresolved.message);
  const indexed = compiled.snapshot.services[0].operations.map(
    ({ pointer, operationKey, contractDigest, modelIds }) => {
      const { folder, origin, prior } = placements.get(pointer) ?? { folder: '' };
      const unchanged = prior?.contractDigest === contractDigest && prior.pointer === pointer;
      return {
        pointer,
        operationKey,
        contractDigest,
        modelIds,
        revision: unchanged ? prior.revision : revision,
        folder,
        ...(origin ? { origin } : {}),
      };
    },
  );
  const next = { ...service, models, operations: indexed };
  checkLayout(next);
  const warnings = compiled.diagnostics.map((d) => d.pointer + ' ' + d.message);
  return { service: next, operations: compiled.bindings.operations, warnings };
};

export const editService = async (project: ApiCenterProject, change: Change) => {
  const current = project.services.find((s) => s.serviceId === change.serviceId);
  if (!current) throw invalid('目标服务不存在');
  const placements = new Map<string, Placement>();
  const warnings: string[] = [];
  let draft: Service;
  if (change.kind === 'import') {
    const merged = await mergeImport(current, change);
    draft = { ...current, document: merged.document };
    warnings.push(...merged.warnings);
    for (const prior of current.operations)
      placements.set(prior.pointer, { prior, folder: prior.folder, origin: prior.origin });
    for (const [pointer, item] of merged.selected)
      placements.set(pointer, { ...item, folder: change.folder ?? item.prior?.folder ?? '' });
  } else {
    const { name, environments, folders, moves, remove } = change;
    const { document, operations, diagnostics } = parseApiDocument(change.text);
    if (diagnostics.length) throw invalid(diagnostics[0].pointer + ' ' + diagnostics[0].message);
    draft = { ...current, document, name, environments, folders };
    const targets = new Map(moves.map((m) => [m.operationKey, m]));
    const known = new Set(current.operations.map((o) => o.operationKey));
    if (
      targets.size !== moves.length ||
      [...targets.keys(), ...remove].some((key) => !known.has(key))
    )
      throw invalid('操作已变化');
    for (const prior of current.operations) {
      const move = targets.get(prior.operationKey);
      if (remove.includes(prior.operationKey)) {
        if (move || operations.has(prior.pointer)) throw invalid('删除项仍在文档中');
        warnings.push('移除 ' + prior.pointer + '，已安装应用仍保留副本。');
        continue;
      }
      const pointer = move?.pointer ?? prior.pointer;
      if (!operations.has(pointer) || placements.has(pointer))
        throw invalid('不能隐式删除或覆盖 ' + prior.pointer + '，请从接口标签修改路径或显式删除');
      placements.set(pointer, {
        prior,
        origin: prior.origin,
        folder: move?.folder ?? prior.folder,
      });
    }
  }
  if (change.kind === 'edit' && change.newFolder) {
    for (const pointer of inspectApiDocument(draft.document).operations.keys())
      if (!placements.has(pointer)) placements.set(pointer, { folder: change.newFolder });
  }
  const next = await indexService(project, draft, placements);
  for (const op of next.service.operations) {
    const prior = placements.get(op.pointer)?.prior;
    if (prior && prior.contractDigest !== op.contractDigest)
      warnings.push('契约变化 ' + op.pointer + '，请核对场景及调用方');
  }
  return {
    project: {
      ...project,
      revision: project.revision + 1,
      services: project.services.map((s) => (s === current ? next.service : s)),
    },
    operations: next.operations,
    warnings: [...warnings, ...next.warnings],
    archived: false,
  };
};
