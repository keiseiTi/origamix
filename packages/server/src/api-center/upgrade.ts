import {
  compareApiSnapshots,
  compileApiSnapshot,
  browserApiHost as host,
  inspectApiDocument,
  selectApiDocument,
  type ApiDraft,
  type ApiChange,
} from '@origamix/api-core';
import {
  equalJson,
  type ApiChangeRequest,
  type ApiCenterProject,
  type ApiSnapshot,
} from '@origamix/shared';
import { conflict, invalid } from '../errors';
import { stableId } from './edit-service';
import type { State } from './storage';

type Copy = ApiSnapshot['services'][number];
type Upgrade = Extract<ApiChangeRequest, { kind: 'upgrade' }>;
type Install = Extract<ApiChangeRequest, { kind: 'install' }>;

export const install = async (
  project: ApiCenterProject,
  change: Install,
  previous?: ApiSnapshot,
  replacing?: Copy,
) => {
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
  if (
    !replacing &&
    linked.some((s) => s.operations.some((op) => operationKeys.includes(op.operationKey)))
  )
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
  const serviceId =
    replacing?.serviceId ?? stableId('service', [projectId, project.apiProjectId, revision]);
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
      apiId:
        replacing?.operations.find((op) => op.operationKey === operationKey)?.apiId ??
        stableId('api', [serviceId, operationKey]),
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
    services: replacing ? services.map((s) => (s === replacing ? copy : s)) : [...services, copy],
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

const inspectCopy = async (state: State, serviceId: string) => {
  const snapshot = state.installation?.snapshot;
  const service = snapshot?.services.find((item) => item.serviceId === serviceId);
  if (!snapshot || !service || !state.inspect) throw conflict('应用副本不存在，请刷新');
  const { references, digest } = await state.inspect();
  const keys = new Set(service.operations.map((item) => item.apiId));
  const usages = references.filter((ref) => !ref.apiId || keys.has(ref.apiId));
  const warnings = usages.map((ref) => {
    const outputs = ref.outputs.map((item) => item.nodeId + ' 使用 ' + item.path);
    return [ref.location, ...outputs].join(' · ');
  });
  return { snapshot, service, usages, digest, warnings };
};

export const removeCopy = async (
  state: State,
  change: Extract<ApiChangeRequest, { kind: 'remove' }>,
) => {
  const { snapshot, service, usages, digest, warnings } = await inspectCopy(
    state,
    change.serviceId,
  );
  const revision = snapshot.revision + 1;
  return {
    snapshot: {
      ...snapshot,
      revision,
      snapshotId: stableId('snapshot', [snapshot.projectId, revision]),
      services: snapshot.services.filter((item) => item !== service),
    },
    digest,
    operations: [],
    warnings: ['移除本应用中的服务副本 ' + service.name, ...warnings],
    blocked: usages.length
      ? '仍有页面、历史版本、应用配置或无法静态确认的脚本引用，请保留副本。'
      : undefined,
  };
};

// An in-place change must preserve existing calls, including those in retained revisions.
// Only prove additive optional parameters. Other wire changes require a separate operation.
const incompatibleOperations = (before: Copy, after: Copy, changes: ApiChange[]) => {
  const current = inspectApiDocument(before.document).operations;
  const incoming = inspectApiDocument(after.document).operations;
  const affected = new Set<string>();
  const onlyOptional = new Map<string, string>();
  for (const item of before.operations) {
    const prior = current.get(item.pointer)?.definition.parameters ?? [];
    const params = incoming.get(item.pointer)?.definition.parameters;
    if (!Array.isArray(prior) || !Array.isArray(params) || params.length <= prior.length) continue;
    if (!prior.every((p, i) => equalJson(p, params[i]))) continue;
    if (
      params
        .slice(prior.length)
        .every((p) => p && !p.required && !p.$ref && ['query', 'header'].includes(p.in))
    )
      onlyOptional.set(item.apiId, item.pointer + '/parameters');
  }
  for (const change of changes) {
    if (change.impact !== 'call') continue;
    const prefix = onlyOptional.get(change.apiId);
    if (!prefix || (change.pointer !== prefix && !change.pointer.startsWith(prefix + '/')))
      affected.add(change.apiId);
  }
  return affected;
};

export const upgrade = async (project: ApiCenterProject, state: State, change: Upgrade) => {
  const { service, snapshot, usages, digest, warnings } = await inspectCopy(
    state,
    change.serviceId,
  );
  const origin = service.source;
  if (
    !origin ||
    origin.apiProjectId !== project.apiProjectId ||
    origin.workspaceId !== project.workspaceId
  )
    throw conflict('应用与来源不匹配或已经解除关联');
  const source = project.services.find((s) => s.serviceId === origin.serviceId);
  const keys = service.operations.map((op) => op.operationKey);
  const missing = service.operations.filter(
    (op) => !source?.operations.some((item) => item.operationKey === op.operationKey),
  );
  if (missing.length) {
    return {
      snapshot,
      digest,
      operations: [],
      warnings: [...missing.map((op) => '来源已移除 ' + op.pointer), ...warnings],
      blocked: '无法整体升级。请保留现有副本，解除关联后重新选择所需操作。',
    };
  }
  const input: Install = {
    kind: 'install',
    projectId: change.projectId,
    installedRevision: change.installedRevision,
    apiProjectId: project.apiProjectId,
    revision: project.revision,
    operationKeys: keys,
    baseUrl: change.baseUrl,
    previewUrl: change.previewUrl,
    auth: change.auth,
    responsePolicy: service.responsePolicy,
  };
  const next = await install(project, input, snapshot, service);
  const updated = next.snapshot.services.find((s) => s.serviceId === service.serviceId)!;
  const changes = compareApiSnapshots(
    { ...snapshot, services: [service] },
    { ...next.snapshot, services: [updated] },
  );
  const unsafe = incompatibleOperations(service, updated, changes);
  const labels = { description: '展示', call: '调用', reauthorize: '重新核对认证和地址' };
  const details = changes.map(({ apiId, impact, pointer }) => {
    return labels[impact] + ' · ' + apiId + ' · ' + pointer;
  });
  const affected = usages.find((ref) => (ref.apiId ? unsafe.has(ref.apiId) : unsafe.size > 0));
  const authUsed = usages.some((ref) => ref.scope === 'auth');
  const parallel = change.mode === 'parallel';
  const blocked = parallel
    ? undefined
    : authUsed && change.auth !== 'inherit'
      ? '应用认证仍使用这个服务，请明确授权或选择并存。'
      : affected
        ? affected.location + ' 可能失效，请选择并存并在逻辑流中逐页切换。'
        : undefined;
  if (parallel) {
    // Keep references on the old IDs. Only the newly linked service follows later upgrades.
    const retained = structuredClone(service);
    delete retained.source;
    retained.name = service.name.slice(0, 170) + ' · 保留版 r' + origin.revision;
    const others = snapshot.services.map((s) => (s === service ? retained : s));
    const copy = await install(project, input, { ...snapshot, services: others });
    next.snapshot = copy.snapshot;
    next.operations = copy.operations;
  }
  return {
    ...next,
    digest,
    blocked,
    warnings: [
      '来源 r' +
        origin.revision +
        ' → r' +
        project.revision +
        ' · 整组更新 ' +
        keys.length +
        ' 个操作及共享模型',
      parallel
        ? '旧副本解除关联并保留原 ID，新版使用新 ID。页面不会自动修改。'
        : '原位升级保留应用接口 ID。',
      '原地址 ' + service.endpoints.map((e) => e.environmentId + ' ' + e.baseUrl).join('，'),
      '原认证 ' + (service.auth === 'inherit' ? '继承应用认证' : '不继承'),
      ...next.warnings,
      ...details,
      ...warnings,
    ],
  };
};
