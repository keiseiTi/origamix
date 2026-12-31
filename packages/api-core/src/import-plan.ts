import { type ApiCenterProject, type ApiChangeRequest } from '@origamix/shared';
import {
  ApiDocumentError,
  child,
  inspectApiDocument,
  object,
  parseApiDocument,
  segments,
  type JsonObject,
  type Operation,
} from './document.ts';
import { collectDependencies, expansionBudget } from './dependencies.ts';
import { compareFacts } from './compare.ts';
import { selectApiDocument } from './select.ts';

type Service = ApiCenterProject['services'][number];
type Import = Extract<ApiChangeRequest, { kind: 'import' }>;
const fail = (message: string): never => {
  throw new ApiDocumentError('/paths', message);
};
const route = (op: Operation) => op.method + ' ' + op.path.replace(/\{[^}]+\}/g, '{}');
const externalId = (op: Operation) => {
  const id = op.definition.operationId;
  return typeof id === 'string' && id.trim() && id.length <= 200 ? id : undefined;
};

// Keep the accepted source fingerprint separate from the executable digest. Descriptions matter here.
const describeOperation = async (doc: JsonObject, op: Operation, spend: () => void) => {
  const { facts, issues } = collectDependencies(doc, op, spend);
  if (issues.length) throw new ApiDocumentError(issues[0].pointer, issues[0].message);
  const rows = [...facts.call, ...facts.description, ...facts.reauthorize].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  const bytes = new TextEncoder().encode(JSON.stringify([op.pointer, rows]));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return {
    facts,
    digest: Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join(''),
  };
};

export const planImport = async (service: Service, text: string, sourceName: string) => {
  const incoming = parseApiDocument(text);
  const current = inspectApiDocument(service.document);
  const spend = expansionBudget();
  if (incoming.operations.size > 200) fail('单次导入最多 200 个接口');
  const rows = [];
  const matched = new Set<string>();
  const entries = [...incoming.operations.values()];
  for (const op of entries) {
    const id = externalId(op);
    const candidates = service.operations.filter((item) => {
      const prior = current.operations.get(item.pointer)!;
      const origin = item.origin;
      return (
        route(prior) === route(op) ||
        (origin?.name === sourceName &&
          (origin.pointer === op.pointer || (!!id && origin.operationId === id)))
      );
    });
    for (const item of candidates) matched.add(item.operationKey);
    const prior = candidates.length === 1 ? candidates[0] : undefined;
    const duplicate = !!id && entries.filter((entry) => externalId(entry) === id).length > 1;
    let status = '新增';
    let digest = '';
    let changes: ReturnType<typeof compareFacts> = [];
    let diagnostic = '';
    try {
      const remote = await describeOperation(incoming.document, op, spend);
      digest = remote.digest;
      if (!Object.keys(object(op.definition.responses)).length)
        throw new ApiDocumentError(op.pointer, '请补充响应定义');
      if (duplicate || candidates.length > 1 || (prior && prior.origin?.name !== sourceName))
        status = '冲突';
      if (prior) {
        const local = await describeOperation(
          service.document,
          current.operations.get(prior.pointer)!,
          spend,
        );
        changes = compareFacts(local.facts, remote.facts);
        if (status !== '冲突') {
          const base = prior.origin?.digest;
          if (local.digest === digest) status = '未变化';
          else if (base === digest) status = '保留本地';
          else if (base === local.digest) status = '更新';
          else status = '冲突';
        }
      }
    } catch (error) {
      if (!(error instanceof ApiDocumentError)) throw error;
      status = '未解析';
      diagnostic = error.pointer + ' ' + error.message;
    }
    rows.push({
      op,
      status,
      diagnostic,
      candidates,
      changes,
      prior,
      origin: { name: sourceName, digest, pointer: op.pointer, ...(id ? { operationId: id } : {}) },
    });
  }
  const missing = service.operations.filter(
    (item) => item.origin?.name === sourceName && !matched.has(item.operationKey),
  );
  return { incoming, rows, missing };
};

export const removeOperation = (document: JsonObject, pointer: string) => {
  const [, path, method, custom] = segments(pointer);
  const paths = object(document.paths);
  const item = object(paths[path]);
  if (custom) {
    const methods = object(item.additionalOperations);
    delete methods[custom];
    if (!Object.keys(methods).length) delete item.additionalOperations;
  } else delete item[method];
  if (!Object.keys(item).length) delete paths[path];
};
export const putOperation = (
  document: JsonObject,
  path: string,
  method: string,
  definition: JsonObject,
) => {
  if (!path.startsWith('/') || /[?#\s]/.test(path) || !/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(method))
    fail('请检查方法和路径');
  const paths = object(document.paths);
  document.paths = paths;
  const item = object(paths[path]);
  paths[path] = item;
  const key = method.toLowerCase();
  const at = child('/paths', path);
  if (
    ['get', 'head', 'put', 'delete', 'post', 'patch', 'options', 'trace', 'query'].includes(key)
  ) {
    if (Object.hasOwn(item, key)) fail('目标方法和路径已存在');
    item[key] = definition;
    return child(at, key);
  }
  const extra = object(item.additionalOperations);
  if (Object.hasOwn(extra, method) || ['__proto__', 'constructor', 'prototype'].includes(method))
    fail('自定义方法无效或重复');
  extra[method] = definition;
  item.additionalOperations = extra;
  return child(at + '/additionalOperations', method);
};

// Merge only the selected dependency closure. Shared components cannot change an unselected operation.
const mergeSelected = (base: JsonObject, part: JsonObject) => {
  const result = structuredClone(base);
  const paths = object(result.paths);
  result.paths = paths;
  for (const [path, item] of Object.entries(object(part.paths))) {
    const existing = object(paths[path]);
    for (const [key, value] of Object.entries(object(item))) {
      if (key === 'additionalOperations')
        existing[key] = { ...object(existing[key]), ...object(value) };
      else existing[key] = value;
    }
    paths[path] = existing;
  }
  for (const key of ['definitions', 'parameters', 'responses', 'securityDefinitions'])
    if (part[key]) result[key] = { ...object(result[key]), ...object(part[key]) };
  if (part.components) {
    const components = object(result.components);
    for (const [key, group] of Object.entries(object(part.components)))
      components[key] = { ...object(components[key]), ...object(group) };
    result.components = components;
  }
  return result;
};

export const mergeImport = async (service: Service, change: Import) => {
  const { incoming, rows, missing } = await planImport(service, change.text, change.sourceName);
  const warnings = incoming.diagnostics.map((d) => d.pointer + ' ' + d.message);
  const decisions =
    change.selections ??
    rows
      .filter((row) => ['新增', '更新', '未变化'].includes(row.status))
      .map((row) => ({ pointer: row.op.pointer, target: row.prior?.operationKey }));
  if (!change.selections && rows.some((row) => row.status === '冲突'))
    fail('请逐项选择冲突接口的处理方式');
  if (new Set(decisions.map((d) => d.pointer)).size !== decisions.length)
    fail('不能重复选择同一操作');
  const selected = new Map<
    string,
    {
      prior?: Service['operations'][number];
      origin: NonNullable<Service['operations'][number]['origin']>;
    }
  >();
  const replaced = new Set<string>();
  for (const decision of decisions) {
    const row = rows.find((r) => r.op.pointer === decision.pointer);
    if (!row || row.diagnostic)
      throw new ApiDocumentError(decision.pointer, row?.diagnostic || '操作不存在');
    const prior = row.candidates.find((c) => c.operationKey === decision.target);
    if (decision.target && !prior) fail('无效的匹配目标');
    if (!prior && row.candidates.length) fail('请选择要更新的目标或跳过');
    if (prior && replaced.has(prior.operationKey)) fail('多个接口指向同一更新目标');
    if (prior) replaced.add(prior.operationKey);
    selected.set(decision.pointer, { prior, origin: row.origin });
    warnings.push(row.status + ' · ' + row.op.method + ' ' + row.op.path);
  }
  for (const row of rows)
    if (!selected.has(row.op.pointer))
      warnings.push('跳过 ' + row.op.pointer + ' ' + row.diagnostic);
  for (const item of missing) warnings.push('来源未包含，保留 ' + item.pointer);
  const empty = !service.operations.length && !service.models.length;
  const complete = !incoming.diagnostics.length && selected.size === rows.length;
  if (!selected.size && !(empty && complete && incoming.modelPointers.length))
    fail('请至少选择一个有效接口或导入模型文档');
  if (
    !empty &&
    inspectApiDocument(service.document).version.split('.').slice(0, 2).join('.') !==
      incoming.version.split('.').slice(0, 2).join('.')
  )
    fail('服务规范版本不同，请先转换版本或新建服务');
  const base = structuredClone(service.document);
  for (const item of service.operations)
    if (replaced.has(item.operationKey)) removeOperation(base, item.pointer);
  for (const item of service.operations)
    if (!replaced.has(item.operationKey) && selected.has(item.pointer))
      fail('目标位置仍有其他接口');
  const part =
    complete && empty
      ? incoming.document
      : selectApiDocument(
          incoming.document,
          rows.filter((row) => selected.has(row.op.pointer)).map((r) => r.op),
          true,
        );
  const document = empty ? part : mergeSelected(base, part);
  const after = inspectApiDocument(document);
  const before = inspectApiDocument(service.document);
  const spend = expansionBudget();
  const affected: string[] = [];
  for (const item of service.operations) {
    if (replaced.has(item.operationKey)) continue;
    const op = after.operations.get(item.pointer);
    if (
      !op ||
      (await describeOperation(service.document, before.operations.get(item.pointer)!, spend))
        .digest !== (await describeOperation(document, op, spend)).digest
    )
      affected.push(item.pointer);
  }
  if (affected.length)
    fail('共享定义会影响未选接口 ' + affected.join('、') + '，请一并核对或另建服务');
  for (const [pointer, item] of selected) {
    const op = after.operations.get(pointer);
    if (!op || (await describeOperation(document, op, spend)).digest !== item.origin.digest)
      fail('全局安全或媒体配置冲突，请核对服务设置或另建服务');
  }
  return { document, selected, warnings };
};
