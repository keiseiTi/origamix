import type { ApiChangeRequest, ApiCenterResponse } from '@origamix/shared';
import { actorKey, currentActor } from '../actor';
import { conflict, notFound } from '../errors';
import { hashJson } from '../infrastructure/json-hash';
import { emptyProject, prepareChange, stableId } from './changes';
import type { ApiStore, HistoryEntry, Scope, State, Receipt, Update } from './storage';

const scopeOf = (change: ApiChangeRequest): Scope => ({
  action: change.kind === 'import' ? 'edit' : change.kind,
  apiProjectId: 'apiProjectId' in change ? change.apiProjectId : undefined,
  projectId: 'projectId' in change ? change.projectId : undefined,
});
const findReceipt = (history: HistoryEntry[] | undefined, requestId: string) =>
  history?.find((item) => item.actor === actorKey() && item.receipt.requestId === requestId);

const replay = (entry: HistoryEntry, digest: string) => {
  if (entry.digest !== digest) throw conflict('请求 ID 已用于不同的提交');
  return { result: entry.receipt };
};

const review = async (change: ApiChangeRequest, state: State) => {
  const next = await prepareChange(change, state);
  const revision = 'snapshot' in next ? next.snapshot.revision : next.project.revision;
  const confirmation = hashJson([
    actorKey(),
    change,
    state.source?.project ?? null,
    state.installation?.snapshot ?? null,
    next,
  ]);
  const preview: ApiCenterResponse['preview'] = {
    revision,
    confirmation,
    operations: next.operations,
    warnings: next.warnings,
  };
  return { next, preview };
};

export const createApiCenter = (store: ApiStore) => ({
  list: store.list,
  read: (apiProjectId: string) =>
    store.run({ action: 'read', apiProjectId }, async ({ source }) => {
      if (!source) throw notFound('API 项目不存在');
      return { result: { project: source.project, archived: source.archived } };
    }),
  installed: (projectId: string) =>
    store.run({ action: 'read', projectId }, async ({ installation }) => ({
      result: installation?.snapshot ?? null,
    })),
  receipt: async (
    scope: { apiProjectId: string } | { projectId: string } | { creation: true },
    requestId: string,
  ) => {
    const lookup: Scope =
      'creation' in scope
        ? { action: 'create', apiProjectId: stableId('center', [actorKey(), requestId]) }
        : { ...scope, action: 'read' };
    return store.run(lookup, async ({ source, installation }) => ({
      result: findReceipt((source ?? installation)?.history, requestId)?.receipt ?? null,
    }));
  },
  create: (name: string, requestId: string) => {
    const apiProjectId = stableId('center', [actorKey(), requestId]);
    return store.run<Receipt>({ action: 'create', apiProjectId }, async ({ source }) => {
      const digest = hashJson([name, requestId]);
      const existing = findReceipt(source?.history, requestId);
      if (existing) return replay(existing, digest);
      if (source) throw conflict('项目标识冲突');
      const { subject, workspaceId } = currentActor();
      const receipt = { id: apiProjectId, requestId, revision: 1 };
      return {
        result: receipt,
        source: {
          project: emptyProject(workspaceId, apiProjectId, name.trim()),
          archived: false,
          createdBy: subject,
          history: [{ actor: actorKey(), receipt, digest }],
        },
      };
    });
  },
  preview: (change: ApiChangeRequest) =>
    store.run(scopeOf(change), async (state) => ({
      result: (await review(change, state)).preview,
    })),
  // Store.run holds the source and target locks. Verify authority even when returning an earlier receipt.
  confirm: (change: ApiChangeRequest, confirmation: string, requestId: string) =>
    store.run(scopeOf(change), async (state): Promise<Update<Receipt>> => {
      const id = 'projectId' in change ? change.projectId : change.apiProjectId;
      const previous = 'projectId' in change ? state.installation : state.source;
      const digest = hashJson([change, confirmation]);
      const existing = findReceipt(previous?.history, requestId);
      if (existing) return replay(existing, digest);
      const { next, preview } = await review(change, state);
      if (confirmation !== preview.confirmation) throw conflict('预览已变化，请重新确认');
      const receipt = { id, requestId, revision: preview.revision };
      const history = [...(previous?.history ?? []), { actor: actorKey(), digest, receipt }];
      if ('snapshot' in next)
        return { result: receipt, installation: { snapshot: next.snapshot, history } };
      if (!state.source) throw notFound('API 项目不存在');
      return {
        result: receipt,
        source: { ...state.source, project: next.project, archived: next.archived, history },
      };
    }),
});
