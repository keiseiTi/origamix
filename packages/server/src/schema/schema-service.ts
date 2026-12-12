import { isFileSchemaPage, type FileSchemaPageRef } from './schema-contracts';
import type {
  SchemaWriteOptions,
  WorkingDraftWriteOptions,
  SchemaPageRef,
  SchemaReadResult,
  WorkingSchemaReadResult,
} from './schema-contracts';
import { SchemaValidationError, validateWritableSchema } from './validation/schema-validation';
import { workingResult } from './working-schema-result';
import { assertPageNotDeleting } from '../projects/page-deletion-store';
import { withProjectActivity } from '../projects/project-activity';
import { ProjectManifestStore } from '../projects/project-manifest-store';
import { requireCompatibleSchema } from './schema-compatibility';
import { readTargetSchema } from './target-schema-reader';
import { KeyedQueue } from '../infrastructure/keyed-queue';
import { RevisionCommit, createRevisionSnapshot, validateSnapshot } from './revision-commit';
import { hashSchema } from './schema-hash';
import {
  type OrigamixPageSchema,
  type PageRecord,
  type ProjectRecord,
  type ProjectManifest,
  type WorkingSchemaOperation,
  type RevisionHistory,
  type ReloadFromProjectRequest,
} from '@origamix/shared';

import { ApiError, conflict, invalid, notFound } from '../errors';
import {
  WORKING_SCHEMA_FILE_VERSION,
  type AgentWorkingCommitReceipt,
  type WorkingSchemaFile,
} from './schema-storage';
import { WorkingSchemaStore } from './working-schema-store';
import { applySchemaOperationBatch, SchemaOperationError } from './schema-operation-engine';

export const requireFileSchemaPage = (
  project: ProjectRecord | undefined,
  page: PageRecord | undefined,
): FileSchemaPageRef => {
  if (
    !project ||
    project.status !== 0 ||
    !page ||
    page.status !== 0 ||
    page.projectId !== project.id
  )
    throw notFound('页面不存在');
  return {
    projectPath: project.path,
    pageId: page.id,
    slug: page.slug,
    relativePath: page.relativePath,
  };
};

export const fileSchemaPageResolver =
  (projects: {
    getProject?: (projectId: string) => ProjectRecord | undefined;
    getPage?: (projectId: string, pageId: string) => PageRecord | undefined;
  }) =>
  (projectId: string, pageId: string): FileSchemaPageRef =>
    requireFileSchemaPage(projects.getProject?.(projectId), projects.getPage?.(projectId, pageId));

// One process-wide page queue is shared by reads, Working writes, revisions and Apply.
const pageQueue = new KeyedQueue();
const fileStore = new WorkingSchemaStore();
const fileCommits = new RevisionCommit(fileStore);
const storeFor = (page: SchemaPageRef) => page.persistence?.store ?? fileStore;
const commitsFor = (page: SchemaPageRef) =>
  page.persistence ? new RevisionCommit(page.persistence.store) : fileCommits;

const withSchemaPageQueue = <T>(
  page: SchemaPageRef,
  action: (page: SchemaPageRef) => Promise<T>,
): Promise<T> => {
  if (page.withPersistence)
    return page.withPersistence((persistence) =>
      action({ ...page, withPersistence: undefined, persistence }),
    );
  if (!isFileSchemaPage(page)) return action(page);
  return withProjectActivity(page.projectPath, () =>
    pageQueue.run(`${page.projectPath}\0${page.pageId}`, async () => {
      await assertPageNotDeleting(page.projectPath, page.pageId);
      return action(page);
    }),
  );
};

export const listRevisionHistory = async (
  page: SchemaPageRef,
  offset = 0,
): Promise<RevisionHistory> => {
  return withSchemaPageQueue(page, async (page) => {
    const working = await getSchemaUnlocked(page);
    const limit = 50;
    const snapshots = await storeFor(page).listRevisions(page, limit + 1, offset);
    return {
      ...(snapshots.length > limit ? { nextOffset: offset + limit } : {}),
      revisions: snapshots.slice(0, limit).map((snapshot) => ({
        revisionId: snapshot.revisionId,
        parentRevisionId: snapshot.parentRevisionId,
        source: snapshot.source,
        createdAt: snapshot.createdAt,
        schemaHash: snapshot.schemaHash,
        isCurrent: snapshot.revisionId === working.lastSavedRevisionId,
        isApplied: !page.persistence && snapshot.schemaHash === working.baselineHash,
      })),
    };
  });
};

export const discardInitializedPageSchema = (page: SchemaPageRef): Promise<void> =>
  !isFileSchemaPage(page)
    ? withSchemaPageQueue(page, (page) => storeFor(page).removePage(page))
    : pageQueue.run(`${page.projectPath}\0${page.pageId}`, () => fileStore.removePage(page));

const readWorking = async (page: SchemaPageRef): Promise<WorkingSchemaFile> => {
  const working = await storeFor(page).readWorking(page);
  return validateWorkingRecord(page, working);
};

const validateWorkingRecord = (page: SchemaPageRef, working: WorkingSchemaFile) => {
  if (
    working.version !== WORKING_SCHEMA_FILE_VERSION ||
    working.pageId !== page.pageId ||
    !working.lastSavedRevisionId ||
    !Number.isSafeInteger(working.workingVersion) ||
    working.workingVersion < 1 ||
    !working.workingHash ||
    !working.savedSchemaHash ||
    !working.baselineHash
  )
    throw invalid('页面工作副本无效');
  return working;
};
export const initializePageSchema = async (
  page: SchemaPageRef,
  schema: OrigamixPageSchema,
  options: SchemaWriteOptions = {},
): Promise<string> => {
  return withSchemaPageQueue(page, async (page) => {
    await commitsFor(page).recover(page);
    await validateWritableSchema(page, schema);
    return (
      await commitsFor(page).commit(
        page,
        createRevisionSnapshot(schema, { kind: 'user', actorId: 'system' }, null),
        options,
      )
    ).revisionId;
  });
};

const getSchemaUnlocked = async (
  page: SchemaPageRef,
  manifest?: ProjectManifest,
): Promise<WorkingSchemaFile> => {
  if (!manifest && isFileSchemaPage(page))
    await new ProjectManifestStore().requireEditable(page.projectPath);
  let working = await commitsFor(page).recover(page);
  if (!working) {
    if (!isFileSchemaPage(page)) throw notFound('页面工作副本不存在');
    // Import the original checkpoint lazily. Preserve its hash as the target baseline.
    const original = await readTargetSchema(page);
    const candidate = requireCompatibleSchema(original);
    await validateWritableSchema(page, candidate);
    await commitsFor(page).commit(
      page,
      createRevisionSnapshot(original, { kind: 'user', actorId: 'system' }, null),
      {},
    );
    working = await readWorking(page);
  }
  validateWorkingRecord(page, working);
  requireCompatibleSchema(working.schema);
  return working;
};
export const getWorkingSchemaState = async (
  page: SchemaPageRef,
): Promise<WorkingSchemaReadResult & { schemaHash: string }> => {
  return withSchemaPageQueue(page, async (page) => {
    const current = await getSchemaUnlocked(page);
    return {
      schema: current.schema,
      revisionId: current.lastSavedRevisionId,
      workingVersion: current.workingVersion,
      workingHash: current.workingHash,
      savedSchemaHash: current.savedSchemaHash,
      baselineHash: current.baselineHash,
      schemaHash: current.workingHash,
    };
  });
};

/** Inspect live references without importing previously unopened file-backed pages. */
export const inspectPageForDeletion = (page: SchemaPageRef, targetId: string) =>
  withSchemaPageQueue(page, async (resolved) => {
    const retained = await commitsFor(resolved).recover(resolved);
    const working = retained && validateWorkingRecord(resolved, retained);
    const applied = isFileSchemaPage(resolved)
      ? requireCompatibleSchema(await readTargetSchema(resolved))
      : undefined;
    if (!working && !applied) throw conflict('无法核对页面工作副本');
    if (resolved.pageId === targetId) {
      if (working && working.workingHash !== working.savedSchemaHash)
        throw conflict('页面有未保存的草稿，请先保存版本再删除');
      if (working && applied) {
        const hash = hashSchema(applied);
        if (hash !== working.baselineHash && hash !== working.savedSchemaHash)
          throw conflict('schema.json 已被外部修改，请先核对并重新加载');
      }
      return;
    }
    const inspect = (schema: OrigamixPageSchema, source: string) => {
      for (const [flowId, flow] of Object.entries(schema.flows)) {
        for (const [nodeId, node] of Object.entries(flow.nodes)) {
          if (node.type === 'navigatePage' && node.props.pageId === targetId)
            return source + ' 的流程 ' + flowId + '（节点 ' + nodeId + '）';
        }
      }
    };
    if (working) {
      const draft = inspect(requireCompatibleSchema(working.schema), '工作副本');
      if (draft) return draft;
      if (working.savedSchemaHash !== working.workingHash) {
        const snapshot = await storeFor(resolved).readRevision(
          resolved,
          working.lastSavedRevisionId,
        );
        validateSnapshot(snapshot);
        if (snapshot.revisionId !== working.lastSavedRevisionId)
          throw invalid('页面 Revision 快照不匹配');
        const saved = inspect(requireCompatibleSchema(snapshot.schema), '最新保存版本');
        if (saved) return saved;
      }
    }
    return applied && inspect(applied, '已应用文件');
  });

export const getRevisionSaveState = (
  page: SchemaPageRef,
  schemaHash: string,
  since: string,
): Promise<'saved' | 'draft' | 'review'> =>
  withSchemaPageQueue(page, async (resolved) => {
    const current = await getSchemaUnlocked(resolved);
    if (
      current.savedSchemaHash === schemaHash ||
      (await storeFor(resolved).hasRevision(resolved, schemaHash, since))
    )
      return 'saved';
    return current.workingHash === schemaHash ? 'draft' : 'review';
  });

export const getPageAgentSnapshot = (page: SchemaPageRef) =>
  withSchemaPageQueue(page, async (page) => {
    const manifest = isFileSchemaPage(page)
      ? await new ProjectManifestStore().requireEditable(page.projectPath)
      : page.persistence!.manifest;
    const working = await getSchemaUnlocked(page, manifest);
    return { manifest, working: workingResult(working) };
  });

export const applyWorkingSchemaOperation = async <T>(
  page: SchemaPageRef,
  expectedRevisionId: string,
  expectedWorkingVersion: number,
  recover: () => Promise<{ result: T; baselineHash: string } | undefined>,
  operation: (
    current: WorkingSchemaReadResult & { schemaHash: string },
  ) => Promise<{ result: T; baselineHash: string }>,
): Promise<T> => {
  return withSchemaPageQueue(page, async (page) => {
    const current = await getSchemaUnlocked(page);
    const recovered = await recover();
    if (recovered) {
      if (current.baselineHash !== recovered.baselineHash)
        await storeFor(page).writeWorking(page, {
          ...current,
          baselineHash: recovered.baselineHash,
        });
      return recovered.result;
    }
    if (
      current.lastSavedRevisionId !== expectedRevisionId ||
      current.workingVersion !== expectedWorkingVersion
    )
      throw conflict('页面已更新，请重新应用');
    if (current.workingHash !== current.savedSchemaHash)
      throw conflict('当前草稿尚未保存版本，请先保存版本再应用到项目');
    const completed = await operation({
      schema: current.schema,
      revisionId: current.lastSavedRevisionId,
      workingVersion: current.workingVersion,
      workingHash: current.workingHash,
      savedSchemaHash: current.savedSchemaHash,
      baselineHash: current.baselineHash,
      schemaHash: current.workingHash,
    });
    await storeFor(page).writeWorking(page, {
      ...current,
      baselineHash: completed.baselineHash,
    });
    return completed.result;
  });
};

export const reloadWorkingSchemaFromTarget = async (
  page: SchemaPageRef,
  expected: ReloadFromProjectRequest,
  readTarget: () => Promise<OrigamixPageSchema>,
): Promise<WorkingSchemaReadResult> => {
  return withSchemaPageQueue(page, async (page) => {
    const current = await getSchemaUnlocked(page);
    if (current.workingVersion !== expected.expectedWorkingVersion)
      throw conflict('页面草稿已更新，请刷新状态后重新确认');
    const schema = await readTarget();
    if (hashSchema(schema) !== expected.expectedTargetHash)
      throw conflict('项目文件已变化，请刷新状态后重新确认');
    const candidate = requireCompatibleSchema(schema);
    await validateWritableSchema(page, candidate);
    await commitsFor(page).commit(
      page,
      createRevisionSnapshot(
        schema,
        { kind: 'user', actorId: 'system' },
        current.lastSavedRevisionId,
      ),
      {},
    );
    const working = { ...(await readWorking(page)), baselineHash: hashSchema(schema) };
    await storeFor(page).writeWorking(page, working);
    return workingResult(working);
  });
};

export const hasValidRevision = async (
  page: SchemaPageRef,
  revisionId: string,
): Promise<boolean> => {
  return withSchemaPageQueue(page, async (page) => {
    try {
      const snapshot = await storeFor(page).readRevision(page, revisionId);
      validateSnapshot(snapshot);
      return snapshot.revisionId === revisionId;
    } catch {
      return false;
    }
  });
};

const writeWorkingDraft = async (
  page: SchemaPageRef,
  current: WorkingSchemaFile,
  schema: OrigamixPageSchema,
  options: WorkingDraftWriteOptions = {},
): Promise<WorkingSchemaReadResult> => {
  const durableSchema = structuredClone(schema);
  const workingHash = hashSchema(durableSchema);
  const updated: WorkingSchemaFile =
    workingHash === current.workingHash
      ? current
      : {
          ...current,
          workingVersion: current.workingVersion + 1,
          workingHash,
          updatedAt: new Date().toISOString(),
          schema: durableSchema,
        };
  let receipt: AgentWorkingCommitReceipt | undefined;
  if (options.agentCommit) {
    receipt = {
      version: 1,
      state: 'prepared',
      runId: options.agentCommit.runId,
      projectId: options.agentCommit.projectId,
      pageId: page.pageId,
      baseWorkingVersion: current.workingVersion,
      resultWorkingVersion: updated.workingVersion,
      resultWorkingHash: updated.workingHash,
      operationDigest: options.agentCommit.operationDigest,
      preparedAt: new Date().toISOString(),
    };
    await storeFor(page).writeAgentCommit(page, receipt);
    await options.afterWorkingStage?.('receipt_prepared');
  }
  if (updated !== current) await storeFor(page).writeWorking(page, updated);
  await options.afterWorkingStage?.('working');
  if (receipt) {
    await storeFor(page).writeAgentCommit(page, {
      ...receipt,
      state: 'committed',
      committedAt: new Date().toISOString(),
    });
    await options.afterWorkingStage?.('receipt_committed');
  }
  return workingResult(updated);
};

export const getAgentWorkingCommitReceipt = async (
  page: SchemaPageRef,
  runId: string,
): Promise<AgentWorkingCommitReceipt | undefined> =>
  withSchemaPageQueue(page, (page) => storeFor(page).readAgentCommit(page, runId));

export const getAgentWorkingCommitEvidence = (page: SchemaPageRef, runId: string) =>
  withSchemaPageQueue(page, async (page) => {
    const receipt = await storeFor(page).readAgentCommit(page, runId);
    if (!receipt) return undefined;
    return { receipt, working: await readRecoveredWorking(page) };
  });

const readWorkingAtVersion = async (page: SchemaPageRef, baseWorkingVersion: number) => {
  const current = await getSchemaUnlocked(page);
  if (current.workingVersion !== baseWorkingVersion)
    throw conflict('页面草稿已更新，请重新加载后再提交');
  return current;
};

interface WorkingOperationInput {
  baseWorkingVersion: number;
  operations: readonly WorkingSchemaOperation[];
}

const prepareWorkingOperations = async (
  page: SchemaPageRef,
  current: WorkingSchemaFile,
  input: WorkingOperationInput,
  requireExecutableFlows: boolean,
): Promise<OrigamixPageSchema> => {
  let candidate: OrigamixPageSchema;
  try {
    candidate = applySchemaOperationBatch(current.schema, input.operations).schema;
  } catch (error) {
    if (error instanceof SchemaOperationError)
      throw new SchemaValidationError({
        code: error.code,
        path: error.path ?? `/operations/${error.operationIndex}`,
        message: error.message,
        ...(error.path ? {} : { operationIndex: error.operationIndex }),
      });
    throw error;
  }
  // Agent completion must produce executable changes, while unrelated editor drafts survive.
  const executableFlowIds = requireExecutableFlows
    ? new Set(
        input.operations.flatMap((operation) =>
          operation.operation === 'addFlow' ||
          operation.operation === 'updateFlow' ||
          operation.operation === 'setElementEventBinding'
            ? [operation.flowId]
            : [],
        ),
      )
    : undefined;
  if (executableFlowIds) {
    const bindingKey = (binding: OrigamixPageSchema['bindElements'][number]): string =>
      JSON.stringify([binding.id, binding.event, binding.flowId]);
    const previousBindings = new Set(current.schema.bindElements.map(bindingKey));
    for (const binding of candidate.bindElements)
      if (!previousBindings.has(bindingKey(binding))) executableFlowIds.add(binding.flowId);
  }
  await validateWritableSchema(page, candidate, executableFlowIds);
  return candidate;
};

/** Same candidate validation as Agent commit, with no candidate/receipt/Revision write. */
export const validateWorkingSchemaOperations = async (
  page: SchemaPageRef,
  input: WorkingOperationInput,
  validateCandidate?: WorkingDraftWriteOptions['validateCandidate'],
): Promise<void> =>
  withSchemaPageQueue(page, async (page) => {
    const current = await readWorkingAtVersion(page, input.baseWorkingVersion);
    const candidate = await prepareWorkingOperations(page, current, input, true);
    await validateCandidate?.(candidate);
  });

export class AgentWorkingCommitUnconfirmedError extends Error {
  constructor(cause: unknown) {
    super('草稿提交结果尚未确认', { cause });
  }
}

export const applyWorkingSchemaOperations = async (
  page: SchemaPageRef,
  input: WorkingOperationInput,
  options: WorkingDraftWriteOptions = {},
): Promise<WorkingSchemaReadResult> => {
  const logFields = {
    event: 'working.commit.completed',
    source: options.agentCommit ? 'agent' : 'editor',
    requestId: options.diagnostics?.requestId,
    runId: options.agentCommit?.runId,
    pageId: page.pageId,
    baseWorkingVersion: input.baseWorkingVersion,
  };
  const logger = options.diagnostics?.logger;
  let commitStarted = false;
  try {
    const result = await withSchemaPageQueue(page, async (page) => {
      const current = await readWorkingAtVersion(page, input.baseWorkingVersion);
      const candidate = await prepareWorkingOperations(
        page,
        current,
        input,
        Boolean(options.agentCommit),
      );
      await options.validateCandidate?.(candidate);
      await options.beforeWrite?.();
      commitStarted = true;
      return writeWorkingDraft(page, current, candidate, options);
    });
    logger?.info({
      ...logFields,
      result: result.workingVersion === input.baseWorkingVersion ? 'unchanged' : 'committed',
      resultWorkingVersion: result.workingVersion,
    });
    return result;
  } catch (error) {
    logger?.[commitStarted ? 'error' : 'warn']({
      ...logFields,
      result: commitStarted ? 'unconfirmed' : 'not_committed',
      errorCode: error instanceof ApiError ? error.code : undefined,
    });
    if (options.agentCommit && commitStarted) throw new AgentWorkingCommitUnconfirmedError(error);
    throw error;
  }
};

export const saveWorkingRevision = async (
  page: SchemaPageRef,
  expectedWorkingVersion: number,
  options: SchemaWriteOptions = {},
): Promise<WorkingSchemaReadResult> => {
  return withSchemaPageQueue(page, async (page) => {
    const current = await getSchemaUnlocked(page);
    if (current.workingVersion !== expectedWorkingVersion)
      throw conflict('页面草稿已更新，请重新保存');
    if (current.workingHash === current.savedSchemaHash) return workingResult(current);
    await options.beforeWrite?.();
    await commitsFor(page).commit(
      page,
      createRevisionSnapshot(current.schema, { kind: 'user' }, current.lastSavedRevisionId),
      options,
    );
    const retained = await readWorking(page);
    requireCompatibleSchema(retained.schema);
    return workingResult(retained);
  });
};

export const restoreRevisionToWorking = async (
  page: SchemaPageRef,
  revisionId: string,
  expectedWorkingVersion: number,
): Promise<WorkingSchemaReadResult> => {
  return withSchemaPageQueue(page, async (page) => {
    const current = await getSchemaUnlocked(page);
    if (current.workingVersion !== expectedWorkingVersion)
      throw conflict('页面草稿已更新，请重新恢复');
    const snapshot = await storeFor(page).readRevision(page, revisionId);
    validateSnapshot(snapshot);
    if (snapshot.revisionId !== revisionId) throw invalid('页面 Revision 快照不匹配');
    const candidate = requireCompatibleSchema(snapshot.schema);
    await validateWritableSchema(page, candidate);
    return writeWorkingDraft(page, current, candidate);
  });
};
export const getSchemaRevision = async (
  page: SchemaPageRef,
  revisionId: string,
): Promise<SchemaReadResult> => {
  return withSchemaPageQueue(page, async (page) => {
    await commitsFor(page).recover(page);
    const snapshot = await storeFor(page).readRevision(page, revisionId);
    validateSnapshot(snapshot);
    if (snapshot.revisionId !== revisionId) throw invalid('页面 Revision 快照不匹配');
    return { schema: snapshot.schema, revisionId: snapshot.revisionId };
  });
};

const readRecoveredWorking = async (page: SchemaPageRef) => {
  const working = await commitsFor(page).recover(page);
  if (!working) throw notFound('页面工作副本不存在');
  return validateWorkingRecord(page, working);
};

/** Startup recovery reads durable commit evidence without initializing Working. */
export const getRetainedWorkingSchemaState = (
  page: SchemaPageRef,
): Promise<WorkingSchemaReadResult> =>
  withSchemaPageQueue(page, async (page) => {
    return workingResult(await readRecoveredWorking(page));
  });
