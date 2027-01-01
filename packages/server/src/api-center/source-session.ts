import type { PoolConnection } from 'mysql2/promise';
import { isDeepStrictEqual } from 'node:util';
import type { Actor, ApiAssetPolicy } from '../actor';
import type { ApiSourceSnapshot } from '../http/extensions';
import { projectPolicyTransaction } from '../projects/web/web-project-repository';
import { conflict } from '../errors';
import { lockSource, saveSource } from './web-store';
import { encode, readSource } from './storage';
import { editService } from './edit-service';
import { checkScenario } from './scenarios';

// Host extensions must finish all work on the caller's transaction before releasing the lock.
export const openApiSource = async (
  connection: PoolConnection,
  actor: Actor,
  id: string,
  policy: ApiAssetPolicy,
) => {
  const source = await lockSource(connection, actor.workspaceId, id);
  if (!source) return null;
  const access = await policy({
    actor,
    asset: { id, workspaceId: actor.workspaceId, createdBy: source.createdBy },
    transaction: projectPolicyTransaction(connection),
  });
  if (!access) return null;
  const { project, archived, scenarios } = source;
  const snapshot = { project, scenarios: access.use ? scenarios : [] };
  let saved = false;
  const requireEdit = () => {
    if (!access.edit || !access.use || archived || saved) throw conflict('当前不能修改 API 项目');
  };
  return {
    access,
    archived,
    snapshot,
    checkScenario,
    prepareImport: async (serviceId: string, sourceName: string, text: string) => {
      requireEdit();
      const next = await editService(project, {
        kind: 'import',
        apiProjectId: id,
        revision: project.revision,
        serviceId,
        sourceName,
        text,
      });
      return { project: next.project, warnings: next.warnings };
    },
    // Only for server-owned snapshots. Never accept a document from a request body here.
    publish: async (
      candidate: ApiSourceSnapshot | { scenarios: ApiSourceSnapshot['scenarios'] },
    ) => {
      requireEdit();
      // Scenario-only changes have their own revisions and never advance the source contract.
      const next =
        'project' in candidate ? { ...candidate.project, revision: project.revision + 1 } : project;
      const current = new Map(scenarios.map((item) => [item.scenarioId, item]));
      const restored = candidate.scenarios.map((item) => {
        const prior = current.get(item.scenarioId);
        if (isDeepStrictEqual(prior, item)) return item;
        const service = next.services.find((s) => s.serviceId === item.serviceId);
        const op = service?.operations.find((o) => o.operationKey === item.operationKey);
        if (!service || !op) throw conflict('缺少场景对应的操作');
        if (op.contractDigest === item.contractDigest)
          checkScenario(service.document, op.pointer, item);
        return {
          ...item,
          revision:
            Math.max(item.revision, prior?.revision ?? 0, source.history.length, next.revision) + 1,
        };
      });
      const document = encode({ ...source, project: next, scenarios: restored });
      readSource(document, id, actor.workspaceId);
      await saveSource(connection, id, document);
      saved = true;
      return { project: next, scenarios: restored };
    },
  };
};
