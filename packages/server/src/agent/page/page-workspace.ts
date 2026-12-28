import { Type } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { SchemaOperationSchema, type SchemaOperation } from '@origamix/shared';
import { conflict, invalid } from '../../errors';
import type { SchemaPageRef } from '../../schema/schema-contracts';
import { hashSchema } from '../../schema/schema-hash';
import { prepareAgentCandidate, type AgentCandidate } from '../../schema/schema-service';
import { SchemaValidationError } from '../../schema/validation/schema-validation';
import { outline, logicSummary, type AgentPageSnapshot } from '../context/context-assembler';
import { AgentEngineError, type AgentEngineTool } from '../model/agent-engine';
import type { AgentRunRecord, AgentRunStore } from '../persistence/contracts';
import type { AgentElementIds } from '../tools/element-ids';
import { hashOperations } from '../tools/operation-digest';

// Material validators report JSON pointers after the entire batch executes.
// Treat the last matching edit only as a possible boundary, then revalidate it.
const prefixBoundary = (raw: unknown[], path: string) => {
  const [, domain, id] = path.split('/');
  if (!id || !['elements', 'flows'].includes(domain)) return 0;
  for (let index = raw.length - 1; index > 0; index--) {
    const op = raw[index];
    if (!Value.Check(SchemaOperationSchema, op)) continue;
    if (domain === 'flows' && 'flowId' in op && op.flowId === id) return index;
    if (
      domain === 'elements' &&
      (('elementId' in op && op.elementId === id) ||
        (op.operation === 'insertSubtree' && Object.hasOwn(op.elements, id)))
    )
      return index;
  }
  return 0;
};
interface Checkpoint extends AgentCandidate {
  version: number;
  schemaHash: string;
  count: number;
  digest: string;
  lastFailure?: { code: string; path: string; operationIndex?: number };
}
const parameters = Type.Object(
  {
    workspaceVersion: Type.Integer({ minimum: 0 }),
    operations: Type.Array(
      Type.Object({ operation: Type.String() }, { additionalProperties: true }),
      { minItems: 1, maxItems: 200 },
    ),
  },
  { additionalProperties: false },
);

// The owning Run supplies project, page, conversation and starting Working version.
// A retry takes a copy, never mutating the interrupted Run's checkpoint.
export class PageWorkspace {
  private busy = false;
  private failures = 0;
  private constructor(
    private runs: AgentRunStore,
    private run: AgentRunRecord,
    private page: SchemaPageRef,
    private state: Checkpoint,
  ) {}
  static async open(
    runs: AgentRunStore,
    run: AgentRunRecord,
    page: SchemaPageRef,
    { working }: AgentPageSnapshot,
  ) {
    if (working.workingVersion !== run.baseWorkingVersion) throw conflict('页面草稿版本已变化');
    let state: Checkpoint = {
      schema: working.schema,
      baseWorkingHash: working.workingHash,
      schemaHash: working.workingHash,
      version: 0,
      count: 0,
      digest: '',
      flowIds: [],
    };
    if (run.retryOfRunId) {
      const parent = await runs.get(run.retryOfRunId);
      if (
        !parent ||
        parent.projectId !== run.projectId ||
        parent.pageId !== run.pageId ||
        parent.conversationId !== run.conversationId
      )
        throw conflict('无法恢复其他页面或对话的工作区');
      // Retry against the new catalog from Working, never promote an obsolete candidate.
      const document =
        parent.errorCode === 'API_CONTRACT_CHANGED'
          ? undefined
          : await runs.loadWorkspace(parent.id);
      if (document) {
        state = JSON.parse(document) as Checkpoint;
        if (
          !['failed', 'interrupted', 'cancelled'].includes(parent.status) ||
          parent.resultWorkingVersion !== undefined ||
          parent.baseWorkingVersion !== run.baseWorkingVersion ||
          working.workingHash !== state.baseWorkingHash ||
          hashSchema(state.schema) !== state.schemaHash
        )
          throw new AgentEngineError(
            'WORKING_VERSION_CONFLICT',
            '页面或候选已变化，请重新发起修改',
          );
        await runs.saveWorkspace(run.id, document);
      }
    }
    return new PageWorkspace(runs, run, page, state);
  }
  get current() {
    return this.state;
  }
  get pending() {
    return this.busy;
  }
  snapshot(base: AgentPageSnapshot): AgentPageSnapshot {
    return {
      ...base,
      working: { ...base.working, schema: this.state.schema, workingHash: this.state.schemaHash },
    };
  }
  tool(ids: AgentElementIds): AgentEngineTool {
    return {
      name: 'apply_page_operations',
      parameters,
      description:
        '按业务模块增量修改独立工作区，不写 Working。传最新 workspaceVersion（初始 0）和与 complete_page_run 同协议的 operations。失败只保留已验证的前缀。每批后核对反馈，全部完成用最新 workspaceVersion 终态提交。',
      execute: async (raw, signal) => {
        if (!Value.Check(parameters, raw)) throw invalid('请提供工作区版本和 1 至 200 项操作');
        if (raw.workspaceVersion !== this.state.version || this.busy)
          throw invalid(
            '工作区已变化，请使用最新 workspaceVersion ' + this.state.version + ' 核对后继续',
          );
        this.busy = true;
        try {
          const run = await this.runs.get(this.run.id);
          if (!run || !['reading', 'repairing', 'reasoning'].includes(run.status))
            throw conflict('本次任务已停止');
          return await this.apply(raw.operations, ids, signal);
        } finally {
          this.busy = false;
        }
      },
    };
  }
  private async prepare(raw: unknown[], ids: AgentElementIds) {
    const operations: SchemaOperation[] = [];
    for (const [index, item] of raw.entries()) {
      if (!Value.Check(SchemaOperationSchema, item))
        throw new SchemaValidationError({
          code: 'INVALID_OPERATION',
          operationIndex: index,
          path: '/operations/' + index,
          message: '操作参数不符合协议',
        });
      operations.push(item);
    }
    ids.validate(operations);
    const prepared = await prepareAgentCandidate(this.page, this.state, {
      operations,
      baseWorkingVersion: this.run.baseWorkingVersion,
    });
    if (Buffer.byteLength(JSON.stringify(prepared.schema)) > this.run.budget.maxSchemaBytes)
      throw new AgentEngineError('BUDGET_EXCEEDED', '工作区超出页面大小限制');
    return prepared;
  }
  async stageSubmission(operations: SchemaOperation[], ids: AgentElementIds, signal: AbortSignal) {
    const { error } = await this.apply(operations, ids, signal);
    if (error) throw new SchemaValidationError(error);
  }
  private async apply(raw: unknown[], ids: AgentElementIds, signal: AbortSignal) {
    signal.throwIfAborted();
    if (
      Buffer.byteLength(JSON.stringify(raw)) >
      (this.run.budget.maxOperationBytes ?? this.run.budget.maxSchemaBytes)
    )
      throw new AgentEngineError('BUDGET_EXCEEDED', '操作超过预算');
    if (this.failures > this.run.budget.maxRepairAttempts)
      throw new AgentEngineError('BUDGET_EXCEEDED', '工作区修复次数已耗尽');
    const before = this.state;
    let result;
    let error;
    let appliedCount = raw.length;
    try {
      result = await this.prepare(raw, ids);
    } catch (reason) {
      if (!(reason instanceof SchemaValidationError)) throw reason;
      error = reason.issue;
      this.failures++;
      // Recompute once from the last known-good state. A partially executed operation
      // may have mutated its temporary tree, and a prefix may have dangling references.
      appliedCount = error.operationIndex ?? prefixBoundary(raw, error.path);
      if (appliedCount) {
        try {
          result = await this.prepare(raw.slice(0, appliedCount), ids);
        } catch (prefixError) {
          if (!(prefixError instanceof SchemaValidationError)) throw prefixError;
          appliedCount = 0;
        }
      }
    }
    const next: Checkpoint = result
      ? {
          ...before,
          ...result,
          version: before.version + 1,
          schemaHash: hashSchema(result.schema),
          count: before.count + appliedCount,
          digest: hashOperations([before.digest, raw.slice(0, appliedCount)]),
        }
      : { ...before };
    if (error)
      next.lastFailure = {
        code: error.code,
        path: error.path,
        operationIndex: error.operationIndex,
      };
    else delete next.lastFailure;
    signal.throwIfAborted();

    await this.runs.saveWorkspace(this.run.id, JSON.stringify(next));
    this.state = next;
    const elements = next.schema.elements;
    return {
      success: !error,
      workspaceVersion: next.version,
      appliedCount,
      notAppliedCount: raw.length - appliedCount,
      ...(error
        ? { instruction: '只保留前 appliedCount 项。从当前工作区继续未完成的需求，不重放成功项。' }
        : {}),
      error,
      schemaOutline: outline(next.schema),
      logicSummary: logicSummary(next.schema),
      created: Object.keys(elements)
        .filter((id) => !Object.hasOwn(before.schema.elements, id))
        .slice(0, 40),
    };
  }
}
