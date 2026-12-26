import type { BackendServices } from '@/services/backend';
import { equalJson, type OrigamixPageSchema } from '@origamix/shared';

import { isMutationRejected } from '@/services/request';
import { createWorkingTransaction } from './create-working-transaction';

export type WorkingState = Awaited<ReturnType<BackendServices['schemaService']['workingState']>>;

export type Session = {
  scope: {
    projectId: string;
    pageId: string;
  };
  active: boolean;
  ready: boolean;
  generation: number;
  draft: OrigamixPageSchema | null;
  confirmedWorkingSchema: OrigamixPageSchema | null;
  workingVersion: number;
  pending: Promise<void> | null;
  timer: number | null;
  failed: boolean;
  uncertainSchema: OrigamixPageSchema | null;
};

// A lost response may hide a successful write. Only the next matching version confirms it.
const resolveUncertainWrite = (
  session: Session,
  candidate: OrigamixPageSchema,
  working: WorkingState,
) => {
  if (working.workingVersion === session.workingVersion + 1 && equalJson(working.schema, candidate))
    return 'committed';
  if (
    working.workingVersion === session.workingVersion &&
    equalJson(working.schema, session.confirmedWorkingSchema)
  )
    return 'unchanged';
  return 'conflict';
};

type DraftEvents = { onConfirmed: (working: WorkingState) => void; onRecovered: () => void };

const confirmWorking = (session: Session, working: WorkingState, events: DraftEvents) => {
  session.workingVersion = working.workingVersion;
  session.confirmedWorkingSchema = working.schema;
  events.onConfirmed(working);
};

const reconcileWrite = async (
  schemaService: BackendServices['schemaService'],
  session: Session,
  candidate: OrigamixPageSchema,
  events: DraftEvents,
) => {
  const { projectId, pageId } = session.scope;
  const working = await schemaService.workingState(projectId, pageId);
  if (!session.active) throw new Error('编辑会话已关闭');
  const outcome = resolveUncertainWrite(session, candidate, working);
  if (outcome === 'conflict')
    throw new Error('服务器页面已变化，本地草稿已保留。请核对修改后重试加载');
  if (outcome === 'committed') confirmWorking(session, working, events);
  session.uncertainSchema = null;
};

const commitDraft = async (
  schemaService: BackendServices['schemaService'],
  session: Session,
  draft: OrigamixPageSchema,
  events: DraftEvents,
) => {
  const candidate = structuredClone(draft);
  const transaction = createWorkingTransaction(
    {
      scope: session.scope,
      workingVersion: session.workingVersion,
      schema: session.confirmedWorkingSchema!,
    },
    candidate,
  );
  const { scope, baseWorkingVersion, operations } = transaction;
  const request = schemaService.applyWorkingOperations(
    scope.projectId,
    scope.pageId,
    baseWorkingVersion,
    operations,
  );
  try {
    const result = await request;
    if (!session.active) throw new Error('编辑会话已切换，旧请求结果已忽略');
    confirmWorking(session, result, events);
  } catch (error) {
    if (!isMutationRejected(error)) session.uncertainSchema = candidate;
    throw error;
  }
};

// Each waiter rechecks the latest draft after the shared operation settles.
export const flushWorkingDraft = async (
  schemaService: BackendServices['schemaService'],
  session: Session,
  readOnly: boolean,
  events: DraftEvents,
): Promise<void> => {
  while (session.active) {
    if (session.pending) {
      await session.pending;
      continue;
    }
    let work: Promise<void>;
    if (session.uncertainSchema)
      work = reconcileWrite(schemaService, session, session.uncertainSchema, events);
    else {
      if (!session.draft || equalJson(session.draft, session.confirmedWorkingSchema)) return;
      if (readOnly) throw new Error('当前页面暂时只读，请稍后再试');
      work = commitDraft(schemaService, session, session.draft, events);
    }
    const pending = work
      .then(() => {
        session.failed = false;
        events.onRecovered();
      })
      .finally(() => {
        if (session.pending === pending) session.pending = null;
      });
    session.pending = pending;
    await pending;
  }
  throw new Error('编辑会话已关闭');
};
