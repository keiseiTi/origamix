import { nanoid } from 'nanoid';
import type { ApiImportPreview, ProjectApiDocument, ProjectApiOperation } from '@origamix/shared';

export const newId = (prefix: string) => prefix + '_' + nanoid();

const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([k, v]) => [k, canonical(v)]),
        )
      : value;
const equal = (a: unknown, b: unknown) =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

const route = (op: Pick<ProjectApiOperation, 'method' | 'path'>) =>
  op.method + ' ' + op.path.replace(/\{[^{}]+\}/g, '{}');

export const matchImports = (
  doc: ProjectApiDocument,
  serviceId: string,
  source: string,
  preview: ApiImportPreview,
) => {
  const existing = doc.operations.filter((o) => o.serviceId === serviceId);
  const owned = existing.filter((o) => o.source === source);
  const possible = new Set<string>();
  const byRoute = new Map(existing.map((o) => [route(o), o]));
  const byId = new Map<string, ProjectApiOperation[]>();

  for (const o of owned)
    if (o.operationId) {
      const list = byId.get(o.operationId) ?? [];
      list.push(o);
      byId.set(o.operationId, list);
    }
  const counts = new Map<string, number>();

  for (const { operationId } of preview.operations)
    if (operationId) counts.set(operationId, (counts.get(operationId) ?? 0) + 1);
  const rows = preview.operations.map((op) => {
    const hit = byRoute.get(route(op));
    const identities = op.operationId ? byId.get(op.operationId) : undefined;
    const ambiguousId = Boolean(
      op.operationId && (counts.get(op.operationId)! > 1 || (identities?.length ?? 0) > 1),
    );
    const candidates = new Set(ambiguousId && hit ? [] : identities);
    if (hit) candidates.add(hit);
    const choices = [...candidates];
    choices.forEach((o) => possible.add(o.apiId));
    const previous = choices[0];
    const conflict =
      choices.length > 1 ||
      Boolean(hit && hit.source !== source) ||
      Boolean(ambiguousId && !hit && choices.length);
    const entry = { ...op, source, serviceId };
    const state = conflict
      ? '冲突'
      : !previous
        ? '新增'
        : equal(previous, { ...entry, apiId: previous.apiId })
          ? '未变化'
          : '修改';
    return { entry, choices, state, previous };
  });

  // A partial parse cannot prove anything was removed.
  const removed = preview.failures.length ? [] : owned.filter((o) => !possible.has(o.apiId));
  return { rows, removed };
};

export const mergeImports = (
  doc: ProjectApiDocument,
  rows: ReturnType<typeof matchImports>['rows'],
  selected: Map<number, string>,
  removed: Set<string>,
) => {
  const updates = new Map<string, ProjectApiOperation>();
  for (const [i, target] of selected) {
    const apiId = target || newId('api');
    if (updates.has(apiId) || removed.has(apiId))
      throw new Error('多条变更指向同一个接口，请重新选择');
    updates.set(apiId, { ...rows[i].entry, apiId });
  }
  const operations = doc.operations
    .filter((o) => !removed.has(o.apiId))
    .map((o) => {
      const next = updates.get(o.apiId);
      updates.delete(o.apiId);
      return next ?? o;
    });
  return { ...doc, operations: operations.concat([...updates.values()]) };
};

const diff = <T extends { name: string }>(
  kind: string,
  before: T[],
  after: T[],
  key: (item: T) => string,
) => {
  const old = new Map(before.map((item) => [key(item), item]));
  const next = new Map(after.map((item) => [key(item), item]));
  return Array.from(new Set([...old.keys(), ...next.keys()])).flatMap((id) => {
    const from = old.get(id),
      to = next.get(id);
    if (equal(from, to)) return [];
    return [
      {
        kind,
        id,
        from,
        to,
        state: !from ? '新增' : !to ? '移除' : '修改',
        name: (to ?? from)!.name,
      },
    ];
  });
};

export const changes = (doc: ProjectApiDocument, next: ProjectApiDocument) => [
  ...diff('环境', doc.environments, next.environments, (e) => e.environmentId),
  ...diff('服务', doc.services, next.services, (s) => s.serviceId),
  ...diff('接口', doc.operations, next.operations, (o) => o.apiId),
];
