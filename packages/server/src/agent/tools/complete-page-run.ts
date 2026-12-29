import type { PageWorkspace } from '../page/page-workspace';
import { Type } from '@sinclair/typebox';
import type { DiagnosticLogger } from '../../logging/logger';
import { createAgentElementIds, type AgentElementIds } from './element-ids';
import type { ProjectMaterialReader } from './material-reader';
import { nanoid } from 'nanoid';
import { hashOperations as operationDigest } from './operation-digest';
import { Value } from '@sinclair/typebox/value';
import {
  CompletePageRunInputSchema,
  CompletePageRunToolParametersSchema,
  type CompletePageRunInput,
  type ClarificationCandidate,
  type PageAgentOutcome,
  getAgentElementLabel,
  type ProjectApiDocument,
  type ClarificationResult,
} from '@origamix/shared';

import type { AgentRunService } from '../page/run-service';
import type { AgentProjects, AgentRunStore, AgentSchemaPage } from '../persistence/contracts';
import { ApiError, conflict, invalid, notFound } from '../../errors';
import {
  AgentWorkingCommitUnconfirmedError,
  applyWorkingSchemaOperations,
  getWorkingSchemaState,
  requireFileSchemaPage,
} from '../../schema/schema-service';
import { SchemaValidationError } from '../../schema/validation/schema-validation';
import {
  AgentEngineError,
  AgentToolValidationError,
  workingCommitUnconfirmed,
  type AgentEngineTool,
} from '../model/agent-engine';

export interface CompletePageRunToolScope {
  runId: string;
  messageId: string;
  projectId: string;
  pageId?: string;
  baseWorkingVersion: number;
  apiBaseline?: ProjectApiDocument;
  maxSchemaBytes: number;
  maxOperationBytes?: number;
  maxRepairAttempts: number;
}

export interface CompletePageRunToolDependencies {
  logger?: DiagnosticLogger;
  componentRequest?: ClarificationResult['componentRequest'];
  workspace?: PageWorkspace;
  loadMaterials: ProjectMaterialReader;
  projects: AgentProjects;
  resolvePage?: AgentSchemaPage;
  runs: Pick<AgentRunStore, 'get'>;
  runService: AgentRunService;
}

export interface CompletePageRunResult {
  accepted: true;
  outcome: PageAgentOutcome;
  response: string;
  resultWorkingVersion?: number;
}

const assertNotCancelled = (signal: AbortSignal): void => {
  if (signal.aborted)
    throw signal.reason instanceof AgentEngineError
      ? signal.reason
      : new AgentEngineError('CANCELLED', '页面请求已取消');
};

const terminalOutcome = (input: CompletePageRunInput): PageAgentOutcome => {
  if (input.outcome === 'apply_changes')
    return input.answeredQuestion ? 'changed_and_answered' : 'changed';
  if (input.outcome === 'answer_only') return 'answered_only';
  return input.outcome;
};

const terminalResponse = (input: CompletePageRunInput): string =>
  input.outcome === 'needs_clarification' ? input.question : input.response;

type SubmittedOperations = NonNullable<
  Extract<CompletePageRunInput, { outcome: 'apply_changes' }>['operations']
>;
const requireSubmissionAuthority = async (
  dependencies: CompletePageRunToolDependencies,
  scope: CompletePageRunToolScope,
) => {
  const run = await dependencies.runs.get(scope.runId);
  if (!run) throw notFound('Agent Run 不存在');
  if (
    run.projectId !== scope.projectId ||
    run.pageId !== scope.pageId ||
    run.userMessageId !== scope.messageId ||
    run.baseWorkingVersion !== scope.baseWorkingVersion
  ) {
    throw conflict('Agent Run 无权结束当前页面请求');
  }
  if (run.status !== 'reading' && run.status !== 'repairing') {
    throw conflict('Agent Run 已提交终态或当前状态不允许提交');
  }
  if (run.status === 'repairing' && run.repairAttempts > scope.maxRepairAttempts) {
    throw new AgentEngineError('BUDGET_EXCEEDED', 'Schema 修复次数已超过本次运行预算');
  }
};
const rejectInvalidBatch = async (
  error: unknown,
  operations: SubmittedOperations,
  signal: AbortSignal,
  dependencies: CompletePageRunToolDependencies,
  scope: CompletePageRunToolScope,
): Promise<never> => {
  const current = await dependencies.runs.get(scope.runId);
  const isWorkingConflict = error instanceof ApiError && error.statusCode === 409;
  const isCancelled = signal.aborted;
  if (
    current?.status === 'validating' &&
    error instanceof SchemaValidationError &&
    !isWorkingConflict &&
    !isCancelled
  ) {
    await dependencies.runService.transition(scope.runId, 'repairing', {
      repairAttempts: current.repairAttempts + 1,
    });
  }
  if (isWorkingConflict)
    throw new AgentToolValidationError({
      kind: 'page_run_validation',
      baseWorkingVersion: scope.baseWorkingVersion,
      retryable: false,
      errors: [
        {
          code: 'WORKING_VERSION_CONFLICT',
          path: '/baseWorkingVersion',
          message: '页面草稿已变化，本次批次不能重试。',
        },
      ],
      instruction: '停止修改；重新读取页面后由用户发起新请求，不重放本次操作。',
    });
  if (error instanceof SchemaValidationError) {
    const canRepair =
      !isCancelled &&
      ((await dependencies.runs.get(scope.runId))?.repairAttempts ?? 0) <= scope.maxRepairAttempts;
    const flowId = error.issue.path.startsWith('/flows/')
      ? error.issue.path.split('/')[2]!.replaceAll('~1', '/').replaceAll('~0', '~')
      : undefined;
    let operationIndex = error.issue.operationIndex;
    if (flowId) {
      for (let index = operations.length - 1; index >= 0; index -= 1) {
        const operation = operations[index]!;
        if ('flowId' in operation && operation.flowId === flowId) {
          if (operation.operation === 'addFlow' || operation.operation === 'updateFlow') {
            operationIndex = index;
            break;
          }
          if (operationIndex === undefined) operationIndex = index;
        }
      }
    }
    throw new AgentToolValidationError({
      kind: 'page_run_validation',
      baseWorkingVersion: scope.baseWorkingVersion,
      retryable: canRepair,
      errors: [{ ...error.issue, ...(operationIndex !== undefined ? { operationIndex } : {}) }],
      instruction: canRepair
        ? dependencies.workspace?.current.version
          ? 'Working 未改变，工作区版本 ' +
            dependencies.workspace.current.version +
            ' 已保留 ' +
            dependencies.workspace.current.count +
            ' 项操作。用 apply_page_operations 继续未完成部分，禁止重放已保留的操作。'
          : 'Working 未改变。按 code/path/operationIndex 修复原批次，保留其他操作，针对原始 baseWorkingVersion 重新提交完整 operations；需要时读取节点 Manifest。'
        : 'Working 未改变。修复次数已用尽或 Run 已取消，停止提交并保留草稿。',
    });
  }
  throw error;
};
/**
 * Creates the sole model-visible terminal decision for a Page Agent Run.
 * All authority is captured by the Server; model input contains only the decision payload.
 */
export const createCompletePageRunTool = (
  dependencies: CompletePageRunToolDependencies,
  scope: CompletePageRunToolScope,
  elementIds: AgentElementIds = createAgentElementIds(),
): AgentEngineTool => {
  const workspace = dependencies.workspace;
  const finishWorkspace = Type.Object(
    {
      outcome: Type.Literal('apply_changes'),
      workspaceVersion: Type.Integer({ minimum: 1 }),
      response: Type.String({ minLength: 1, maxLength: 40000 }),
      answeredQuestion: Type.Optional(Type.Boolean()),
    },
    { additionalProperties: false },
  );
  let rejectedWrite = false;
  const terminalToolName = 'complete_page_run';

  const readDecision = (raw: unknown, signal: AbortSignal) => {
    assertNotCancelled(signal);
    if (workspace?.pending) throw invalid('请等待工作区操作结束');
    if (Value.Check(finishWorkspace, raw)) {
      if (
        !workspace ||
        workspace.current.version !== raw.workspaceVersion ||
        workspace.current.lastFailure
      )
        throw invalid('请核对工作区版本并修复未完成的操作');
      return {
        outcome: raw.outcome,
        response: raw.response,
        answeredQuestion: raw.answeredQuestion,
        operations: [],
      };
    }
    if (!Value.Check(CompletePageRunInputSchema, raw)) {
      const outcome =
        raw && typeof raw === 'object' && !Array.isArray(raw)
          ? (raw as { outcome?: unknown }).outcome
          : undefined;
      if (outcome === 'apply_changes') rejectedWrite = true;
      const variant = CompletePageRunInputSchema.anyOf.find(
        (schema) => schema.properties.outcome.const === outcome,
      );
      const errors = [...Value.Errors(variant ?? CompletePageRunToolParametersSchema, raw)];
      const detail = errors
        .slice(0, 3)
        .map((error) => `${error.path || '/'}: ${error.message}`)
        .join('；');
      throw new AgentToolValidationError({
        kind: 'page_run_validation',
        baseWorkingVersion: scope.baseWorkingVersion,
        retryable: true,
        errors: errors.slice(0, 3).map((error) => ({
          code: 'INVALID_TOOL_INPUT',
          path: error.path || '/',
          message: error.message,
        })),
        instruction: `${terminalToolName} 参数无效${detail ? `：${detail}` : ''}；${
          outcome === 'apply_changes' || rejectedWrite
            ? '保留其他操作，针对原始 baseWorkingVersion 重新提交完整 operations。'
            : '修正参数并重新提交对应的 outcome；仅回答、无需修改、澄清或拒绝时无需提交 operations。'
        }`,
      });
    }
    const input = raw as CompletePageRunInput;
    if (
      workspace?.current.version &&
      input.outcome !== 'refused' &&
      input.outcome !== 'needs_clarification'
    )
      throw invalid('请通过 apply_page_operations 继续修改，再用最新 workspaceVersion 完成提交');
    if (
      (rejectedWrite || workspace?.current.lastFailure) &&
      (input.outcome === 'no_change_needed' || input.outcome === 'answer_only')
    ) {
      throw invalid('本轮页面写入尚未成功，必须修正并提交 apply_changes，不能报告无需修改或只回答');
    }

    return input;
  };
  const resolvePage = async () =>
    dependencies.resolvePage?.(scope.projectId, scope.pageId!) ??
    requireFileSchemaPage(
      await dependencies.projects.getProject(scope.projectId),
      await dependencies.projects.getPage(scope.projectId, scope.pageId!),
    );

  const resolveCandidates = async (input: CompletePageRunInput) => {
    let candidates: ClarificationCandidate[] | undefined;
    if (input.outcome === 'needs_clarification' && input.candidates?.length) {
      const page = await resolvePage();
      const working = await getWorkingSchemaState(page);
      if (working.workingVersion !== scope.baseWorkingVersion) {
        throw conflict('页面版本已变化，无法发布当前澄清选项');
      }
      const seen = new Set<string>();
      for (const candidate of input.candidates) {
        if (!working.schema.elements[candidate.elementId] || seen.has(candidate.elementId)) {
          throw invalid('澄清候选必须是当前页面中的不同元素');
        }
        seen.add(candidate.elementId);
      }
      const materials = await dependencies.loadMaterials(page.projectPath ?? page.projectId);
      candidates = input.candidates.map((candidate) => ({
        ...candidate,
        label: getAgentElementLabel(
          candidate.elementId,
          working.schema.elements[candidate.elementId],
          materials.manifest.materials.find(
            (material) => material.type === working.schema.elements[candidate.elementId]?.type,
          )?.title,
        ),
      }));
    }

    return candidates;
  };
  const commitOperations = async (
    operations: SubmittedOperations,
    digest: string,
    signal: AbortSignal,
  ) => {
    await dependencies.runService.transition(scope.runId, 'validating');
    let result: { workingVersion: number; workingHash: string };
    try {
      assertNotCancelled(signal);
      if (workspace && operations.length)
        await workspace.stageSubmission(operations, elementIds, signal);
      else elementIds.validate(operations);
      result = await applyWorkingSchemaOperations(
        await resolvePage(),
        { baseWorkingVersion: scope.baseWorkingVersion, operations: workspace ? [] : operations },
        {
          diagnostics: { logger: dependencies.logger },
          apiBaseline: scope.apiBaseline,
          validateCandidate: (candidate) => {
            if (Buffer.byteLength(JSON.stringify(candidate), 'utf8') > scope.maxSchemaBytes)
              throw new AgentEngineError('BUDGET_EXCEEDED', '最终 Schema 大小超过本次运行预算');
          },
          beforeWrite: () => assertNotCancelled(signal),
          agentCommit: {
            runId: scope.runId,
            projectId: scope.projectId,
            operationDigest: digest,
          },
        },
        workspace?.current,
      );
    } catch (error) {
      if (error instanceof SchemaValidationError && error.issue.code === 'API_CONTRACT_CHANGED')
        throw new AgentEngineError('API_CONTRACT_CHANGED', error.issue.message);
      if (error instanceof AgentWorkingCommitUnconfirmedError) throw workingCommitUnconfirmed();
      if (error instanceof AgentEngineError && error.code === 'BUDGET_EXCEEDED') throw error;
      rejectedWrite = true;

      return rejectInvalidBatch(error, operations, signal, dependencies, scope);
    }
    return result;
  };
  return {
    name: terminalToolName,
    description:
      '结束当前页面请求。' +
      '每个 Run 必须且只能成功调用一次。修改时提交完整 operations、本 Run 预检成功的 validationId 或最新 workspaceVersion（三选一），并提供最终回复；多个已有元素匹配但用户没有指定目标或明确批量范围时，必须提交 needs_clarification、question 和真实元素 candidates，不得先修改。只回答、无需修改或拒绝时提交对应 outcome。',
    parameters: CompletePageRunToolParametersSchema,
    execute: async (raw, signal) => {
      const input = readDecision(raw, signal);
      await requireSubmissionAuthority(dependencies, scope);
      const outcome = terminalOutcome(input);
      const operations = input.outcome === 'apply_changes' ? input.operations : undefined;
      const digest = operations
        ? operations.length
          ? operationDigest(operations)
          : workspace!.current.digest
        : undefined;
      const response = terminalResponse(input);
      if (
        operations &&
        Buffer.byteLength(JSON.stringify(operations), 'utf8') >
          (scope.maxOperationBytes ?? scope.maxSchemaBytes)
      ) {
        throw new AgentEngineError('BUDGET_EXCEEDED', 'Operation List 大小已超过本次运行预算');
      }

      const candidates =
        input.outcome === 'needs_clarification' && input.candidates?.length
          ? await resolveCandidates(input)
          : undefined;
      const outcomeJson =
        input.outcome === 'needs_clarification'
          ? {
              clarificationId: `clarification_${nanoid()}`,
              baseWorkingVersion: scope.baseWorkingVersion,
              question: input.question,
              ...(dependencies.componentRequest
                ? { componentRequest: dependencies.componentRequest }
                : {}),
              ...(candidates ? { candidates } : {}),
            }
          : input.outcome === 'apply_changes'
            ? {
                outcome: input.outcome,
                response,
                ...(input.answeredQuestion ? { answeredQuestion: true } : {}),
              }
            : input;
      await dependencies.runService.transition(scope.runId, 'deciding', {
        outcomeJson,
        ...(!operations ? { outcome } : {}),
        ...(operations
          ? {
              operationCount: operations.length || workspace!.current.count,
              operationDigest: digest,
            }
          : {}),
      });

      if (!operations) {
        return { accepted: true, outcome, response } satisfies CompletePageRunResult;
      }

      const result = await commitOperations(operations, digest!, signal);
      // Once Working may have changed, a receipt failure cannot trigger a model repair.
      try {
        await dependencies.runService.recordWorkingCommit(
          scope.runId,
          result.workingVersion,
          result.workingHash,
        );
        await dependencies.runService.transition(scope.runId, 'committing', {
          outcome,
          outcomeJson,
        });
      } catch {
        throw workingCommitUnconfirmed();
      }
      return {
        accepted: true,
        outcome,
        response,
        resultWorkingVersion: result.workingVersion,
      } satisfies CompletePageRunResult;
    },
  };
};
