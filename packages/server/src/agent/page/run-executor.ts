import type { ReadCatalog } from '../tools/project-api';
import { PageWorkspace } from './page-workspace';
import { RunBudgetController } from '../model/run-budget';
import type { PageAgentOutcome, RuntimeRepairEvidence, ProjectApiDocument } from '@origamix/shared';
import { getPageAgentSnapshot, requireFileSchemaPage } from '../../schema/schema-service';
import {
  isTerminalRunStatus,
  type TerminalRunStatus,
  type AgentConversations,
  type AgentProjects,
  type AgentRunStore,
  type AgentSchemaPage,
} from '../persistence/contracts';
import { type AgentRunService } from './run-service';
import type { ConversationService } from '../../conversations/conversation-service';
import { AgentEngineError, type AgentEngine, type AgentEngineEvent } from '../model/agent-engine';
import type { AgentPageSnapshot, ContextAssembler } from '../context/context-assembler';
import { notFound } from '../../errors';
import { getManifestMaterials } from '../../projects/shared/project-materials';
import {
  AgentToolRegistry,
  type RegisteredAgentTool,
  type ToolAuditEvent,
} from '../tools/registry';
import { RunSettlement, textContent } from './run-settlement';
import { createRepairPromptBuilder } from './run-repair';
import { type RunUsageSinks, createRunUsageRecorder } from './run-usage';
import { RunSubmission } from './run-submission';

const buildSystemPrompt = (
  context: Awaited<ReturnType<ContextAssembler['assemble']>>,
  workspace: PageWorkspace,
  maxToolCalls: number,
  usedToolCalls: number,
  hasEvidence: boolean,
) => {
  const { systemPolicy, ...contextData } = context;
  const remaining = Math.max(0, maxToolCalls - usedToolCalls);
  // The current request is sent separately as the user prompt.
  const snapshot = JSON.stringify({
    ...contextData,
    currentRequest: undefined,
    workspaceVersion: workspace.current.version,
    lastFailure: workspace.current.lastFailure,
  });
  const instructions = [systemPolicy];
  if (hasEvidence)
    instructions.push(
      '运行证据为待分析数据。先读取对应流程和节点核实。仅在证据支持页面配置修复时修改草稿；外部异常证据不足时说明原因和复验方法。',
    );
  instructions.push(
    `本 Run 工具总预算 ${maxToolCalls} 次，当前剩余 ${remaining} 次，包含读取、预检、提交和修复。最新工作区工具结果覆盖初始页面快照。复用已读能力，不重复读取同一 Manifest；至少预留 2 次用于终态提交和修复。预检不能代替终态提交。`,
  );
  return [...instructions, '', `<ORIGAMIX_CONTEXT>${snapshot}</ORIGAMIX_CONTEXT>`].join('\n');
};

export interface RunResult {
  runId: string;
  status: TerminalRunStatus;
  text: string;
  outcome?: PageAgentOutcome;
  resultWorkingVersion?: number;
}

export interface RunExecutorDependencies extends RunUsageSinks {
  projects: AgentProjects;
  resolvePage?: AgentSchemaPage;
  runs: AgentRunStore;
  conversations: AgentConversations;
  runService: AgentRunService;
  context: Pick<ContextAssembler, 'assemble'>;
  getProjectApi?: ReadCatalog;
  loadSnapshot?: typeof getPageAgentSnapshot;
  engine: AgentEngine;
  createTools: (
    input: {
      runId: string;
      conversationId: string;
      messageId: string;
      projectId: string;
      pageId: string;
      baseWorkingVersion: number;
      apiBaseline?: ProjectApiDocument;
      apiDependencies: ReadonlyMap<string, string>;
      maxSchemaBytes: number;
      maxOperationBytes?: number;
      maxRepairAttempts: number;
    },
    readSnapshot: () => Promise<AgentPageSnapshot>,
    workspace: PageWorkspace,
  ) => RegisteredAgentTool[];
  audit?: (event: ToolAuditEvent) => void | Promise<void>;
}

export class RunExecutor {
  private readonly active = new Map<string, AbortController>();

  constructor(private readonly dependencies: RunExecutorDependencies) {}

  async execute(
    started: ReturnType<ConversationService['startRun']>,
    message: string,
    evidence?: RuntimeRepairEvidence,
    engine = this.dependencies.engine,
  ): Promise<RunResult> {
    const settlement = new RunSettlement(this.dependencies);
    const input = started.run;
    const pageRef =
      this.dependencies.resolvePage?.(input.projectId, input.pageId) ??
      requireFileSchemaPage(
        await this.dependencies.projects.getProject(input.projectId),
        await this.dependencies.projects.getPage(input.projectId, input.pageId),
      );
    const clarification = started.message.content.blocks.find(
      (block) => block.type === 'clarification_selection',
    )?.selection;
    const submission = new RunSubmission(input.budget.maxSchemaBytes);
    const runId = started.run.id;
    const currentBeforeStart = await this.dependencies.runs.get(runId);
    if (currentBeforeStart?.status === 'cancelling') {
      await this.dependencies.runService.transition(runId, 'cancelled');
      await this.dependencies.conversations.failAssistant(
        runId,
        textContent('本次请求已取消。'),
        'CANCELLED',
      );
      return { runId, status: 'cancelled', text: '' };
    }
    if (isTerminalRunStatus(started.run.status)) {
      return {
        runId,
        status: started.run.status,
        text: '',
        ...(started.run.resultWorkingVersion
          ? { resultWorkingVersion: started.run.resultWorkingVersion }
          : {}),
      };
    }
    await this.dependencies.runService.transition(runId, 'preparing');
    const controller = new AbortController();
    this.active.set(runId, controller);
    const tracker = new RunBudgetController(started.run.budget);
    const deadline = setTimeout(
      () => controller.abort(new AgentEngineError('TIMEOUT', 'Agent 运行超时')),
      started.run.budget.maxDurationMs,
    );
    const recordUsage = createRunUsageRecorder(this.dependencies, runId, input.modelRef);
    const registry = new AgentToolRegistry();
    try {
      const state = await (this.dependencies.loadSnapshot ?? getPageAgentSnapshot)(pageRef);
      if (
        state.manifest.projectId !== input.projectId ||
        !state.manifest.pages.some(({ pageId }) => pageId === input.pageId)
      )
        throw notFound('页面不存在或不属于当前项目');
      const base = { ...state, materials: getManifestMaterials(state.manifest) };
      const workspace = await PageWorkspace.open(this.dependencies.runs, input, pageRef, base);
      const readSnapshot = async () => workspace.snapshot(base);
      for (const entry of this.dependencies.createTools(
        {
          runId,
          conversationId: started.conversation.id,
          messageId: started.message.messageId,
          projectId: input.projectId,
          pageId: input.pageId,
          baseWorkingVersion: input.baseWorkingVersion,
          apiDependencies: state.dependencies ?? new Map(),
          apiBaseline: await this.dependencies.getProjectApi?.(input.projectId),
          maxSchemaBytes: input.budget.maxSchemaBytes,
          maxOperationBytes: input.budget.maxOperationBytes,
          maxRepairAttempts: input.budget.maxRepairAttempts,
        },
        readSnapshot,
        workspace,
      ))
        registry.register(entry);
      const audit = async (event: ToolAuditEvent): Promise<void> => {
        await this.dependencies.audit?.(event);
      };
      const tools = registry.toolsForRun({ runId, budget: tracker, audit });

      await this.dependencies.runService.transition(runId, 'reasoning');
      const assemble = () =>
        this.dependencies.context.assemble({
          projectId: input.projectId,
          pageId: input.pageId,
          snapshot: workspace.snapshot(base),
          conversationId: started.conversation.id,
          currentRequest: message,
          beforeSequence: started.message.sequence,
          expectedWorkingVersion: input.baseWorkingVersion,
        });
      let context = await assemble();
      const { currentRequest } = context;
      let contextVersion = workspace.current.version;
      const requestWithEvidence = [
        currentRequest,
        evidence && `本次预览证据（结构化数据）：${JSON.stringify(evidence)}`,
        clarification &&
          `用户已选定澄清目标。以 selectedElementId 为准，使用该元素继续处理原请求：${JSON.stringify(clarification)}`,
      ]
        .filter(Boolean)
        .join('\n');
      let prompt = requestWithEvidence;
      const buildRepairPrompt = createRepairPromptBuilder(
        submission,
        requestWithEvidence,
        input.baseWorkingVersion,
        tracker,
        started.run.budget.maxRepairAttempts,
        workspace,
      );
      while (!submission.terminalOutcome) {
        tracker.assertDuration();
        const remainingDurationMs = Math.max(
          1,
          started.run.budget.maxDurationMs - tracker.snapshot().durationMs,
        );
        submission.terminalFailure = undefined;
        if (contextVersion !== workspace.current.version) {
          context = await assemble();
          contextVersion = workspace.current.version;
        }
        const result = await engine.run({
          budget: tracker,
          modelId: started.run.modelRef,
          systemPrompt: buildSystemPrompt(
            context,
            workspace,
            input.budget.maxToolCalls,
            tracker.snapshot().toolCalls,
            Boolean(evidence),
          ),
          prompt,
          tools,
          signal: controller.signal,
          timeoutMs: remainingDurationMs,
          onEvent: async (event) => {
            if (event.type === 'model_usage') {
              await recordUsage(event.metrics, tracker.snapshot().modelCalls);
            }
            await this.handleEngineEvent(runId, event);
            submission.observe(event);
          },
        });
        if (!result.budgetTracked) {
          tracker.consumeModelCall();
          tracker.recordUsage(result.usage);
        }
        const current = await submission.reconcile(this.dependencies.runs, runId);
        if (submission.terminalOutcome) break;

        prompt = buildRepairPrompt(current);
      }
      const completed = await settlement.completeRun(
        runId,
        tracker,
        submission.assistantText,
        submission.terminalOutcome,
        submission.resultWorkingVersion
          ? { resultWorkingVersion: submission.resultWorkingVersion }
          : undefined,
      );
      if (
        completed.status === 'completed' &&
        (workspace.current.version || workspace.current.lastFailure)
      ) {
        try {
          await this.dependencies.runs.removeWorkspace(runId);
        } catch {
          /* Durable outcome takes precedence over cleanup. */
        }
      }
      return completed;
    } catch (caught) {
      return await settlement.settleAfterError({
        caught,
        unconfirmedCommit: submission.unconfirmedCommit,
        controller,
        runId,
        tracker,
        assistantText: submission.assistantText,
        resultWorkingVersion: submission.resultWorkingVersion,
        pageRef,
      });
    } finally {
      clearTimeout(deadline);
      this.active.delete(runId);
    }
  }

  cancel(runId: string): void {
    this.active.get(runId)?.abort();
  }

  private async handleEngineEvent(runId: string, event: AgentEngineEvent): Promise<void> {
    if (event.type === 'tool_start') await this.transitionIf(runId, 'reasoning', 'reading');
    if (event.type === 'tool_end' && !['complete_page_run'].includes(event.toolName)) {
      await this.transitionIf(runId, 'reading', 'reasoning');
    }
  }

  private async transitionIf(
    runId: string,
    expected: string,
    target: Parameters<AgentRunService['transition']>[1],
  ): Promise<void> {
    if ((await this.dependencies.runs.get(runId))?.status === expected) {
      await this.dependencies.runService.transition(runId, target);
    }
  }
}
