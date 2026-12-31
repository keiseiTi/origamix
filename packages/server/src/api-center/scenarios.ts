import { responseSamples } from '@origamix/api-core';
import type { ApiScenario, ScenarioEdit, ScenarioScope } from '@origamix/shared';
import { conflict, invalid, notFound } from '../errors';
import type { Source, State } from './storage';

export const scenarioContext = (state: State, scope: ScenarioScope) => {
  const { source, installation } = state;
  const service = source?.project.services.find((s) => s.serviceId === scope.serviceId);
  const operation = service?.operations.find((o) => o.operationKey === scope.operationKey);
  if (!source || !service || !operation) throw notFound('接口不存在');
  const { application } = scope;
  if (application) {
    const snapshot = installation?.snapshot;
    const installed = snapshot?.services.find(
      (s) =>
        s.source?.workspaceId === source.project.workspaceId &&
        s.source.apiProjectId === scope.apiProjectId &&
        s.source.serviceId === scope.serviceId &&
        s.operations.some(
          (o) => o.apiId === application.apiId && o.operationKey === operation.operationKey,
        ) &&
        s.source.contracts.some(
          (o) =>
            o.operationKey === operation.operationKey &&
            o.contractDigest === operation.contractDigest,
        ),
    );
    if (source.archived || !installed || snapshot?.snapshotId !== application.snapshotId)
      throw conflict('应用关联或契约已变化，请重新选择场景');
  }
  const scenarios = source.scenarios.filter(
    (s) => s.serviceId === service.serviceId && s.operationKey === operation.operationKey,
  );
  return { source, service, operation, scenarios };
};

const checkContent = (value: unknown, key = '', depth = 0): void => {
  if (depth > 32) throw invalid('场景嵌套过深');
  if (
    /password|passwd|secret|authorization|cookie|api[-_]?key|token|密码|密钥/i.test(key) &&
    value !== 'synthetic-token' &&
    value !== null
  )
    throw invalid('请移除凭据，模拟令牌仅允许 synthetic-token');
  if (
    typeof value === 'string' &&
    /Bearer\s+\S+|-----BEGIN .*PRIVATE KEY|eyJ[\w-]+\.[\w-]+\.[\w-]+|sk-[\w-]{12,}|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b1[3-9]\d{9}\b|\b\d{17}[\dX]\b|(?:password|token|secret|api[-_]?key)\s*[:=]/i.test(
      value,
    )
  )
    throw invalid('场景可能包含敏感数据，请使用合成内容');
  if (value && typeof value === 'object')
    for (const [field, item] of Object.entries(value)) checkContent(item, field, depth + 1);
};

export const checkScenario = (
  document: Record<string, unknown>,
  pointer: string,
  value: NonNullable<ScenarioEdit['value']>,
) => {
  checkContent(value.name);
  const { outcome } = value;
  if (outcome.kind !== 'response') return;
  for (const header of outcome.headers ?? []) {
    if (!/^(?:retry-after|content-language|x-[a-z0-9-]+)$/i.test(header.name))
      throw invalid('只允许 Retry-After、Content-Language 和 X- 开头的非敏感响应头');
    checkContent(header.value, header.name);
  }
  try {
    responseSamples(document, pointer).check(outcome);
  } catch (error) {
    throw invalid(error instanceof Error ? error.message : '请检查响应结构');
  }
  if (outcome.body)
    checkContent(outcome.mediaType === 'text/plain' ? outcome.body : JSON.parse(outcome.body));
};

export const reviseScenarios = (source: Source, edit: ScenarioEdit, id: string) => {
  const { service, operation, scenarios } = scenarioContext({ source }, edit);
  if (source.archived || operation.contractDigest !== edit.contractDigest)
    throw conflict('契约已变化或项目已归档');
  const current = scenarios.find((s) => s.scenarioId === id);
  if (edit.target?.revision !== current?.revision || (!edit.value && !current))
    throw conflict('场景已变化，请重新读取');
  const remaining = source.scenarios.filter((s) => s.scenarioId !== id);
  if (!edit.value) return remaining;
  const name = edit.value.name.trim();
  if (scenarios.some((s) => s.scenarioId !== id && s.name === name))
    throw conflict('此接口已有同名场景');
  checkScenario(service.document, operation.pointer, edit.value);
  const next: ApiScenario = {
    version: 1,
    workspaceId: source.project.workspaceId,
    apiProjectId: source.project.apiProjectId,
    serviceId: service.serviceId,
    operationKey: operation.operationKey,
    contractDigest: operation.contractDigest,
    scenarioId: id,
    revision: (current?.revision ?? 0) + 1,
    name,
    outcome: edit.value.outcome,
  };
  return [...remaining, next];
};
