import { equalJson, type ApiSnapshot } from '@origamix/shared';
import { collectDependencies, expansionBudget, type Facts, type Impact } from './dependencies.ts';
import { ApiDocumentError, inspectApiDocument } from './document.ts';

export type ApiChange = { apiId: string; impact: Impact; pointer: string };

const index = (snapshot: ApiSnapshot) => {
  const entries = new Map<string, Facts>();
  const spend = expansionBudget();
  for (const service of snapshot.services) {
    const { operations } = inspectApiDocument(service.document);
    for (const { pointer, apiId } of service.operations) {
      const op = operations.get(pointer);
      if (!op) throw new ApiDocumentError(pointer, '所选操作不存在');
      const { facts } = collectDependencies(service.document, op, spend);
      facts.description.set('/service/name', service.name);
      facts.call.set('/service/responsePolicy', service.responsePolicy);
      facts.reauthorize.set('/service/auth', service.auth);
      facts.reauthorize.set('/service/endpoints', service.endpoints);
      entries.set(apiId, facts);
    }
  }
  return entries;
};

export const compareFacts = (a: Facts, b: Facts) => {
  const changes: { impact: Impact; pointer: string }[] = [];
  for (const impact of ['description', 'call', 'reauthorize'] as const) {
    const keys = new Set([...a[impact].keys(), ...b[impact].keys()]);
    for (const pointer of keys) {
      if (!equalJson(a[impact].get(pointer), b[impact].get(pointer)))
        changes.push({ impact, pointer });
    }
  }
  return changes;
};

// Match installed IDs, never a guessed URL. Report all affected locations, including error branches.
export const compareApiSnapshots = (before: ApiSnapshot, after: ApiSnapshot) => {
  if (before.projectId !== after.projectId)
    throw new ApiDocumentError('/projectId', '只能比较同一应用的快照');
  const old = index(before);
  const current = index(after);
  const changes: ApiChange[] = [];
  for (const apiId of new Set([...old.keys(), ...current.keys()])) {
    const a = old.get(apiId);
    const b = current.get(apiId);
    if (!a || !b) {
      changes.push({ apiId, impact: 'call', pointer: '/operations' });
      continue;
    }
    for (const change of compareFacts(a, b)) changes.push({ apiId, ...change });
  }
  return changes;
};
