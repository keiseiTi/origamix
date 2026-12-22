import type { MessageContent, PageAgentOutcome } from '@origamix/shared';
import type { AgentRunRecord, AgentSchemaPage } from '../persistence/contracts';
import {
  workingCommitOutcome,
  workingCommitRecoveryConflict,
  type WorkingCommitInspection,
} from './run-service';
import { inspectWorkingCommit } from './run-recovery';
import { AgentEngineError, workingCommitUnconfirmed } from '../model/agent-engine';
import { redactAgentMessage } from '../events/safe-error';
import type { RunBudgetController } from '../model/run-budget';
import type { RunExecutorDependencies, RunResult } from './run-executor';

export const textContent = (text: string): MessageContent => ({
  version: '1',
  blocks: [{ type: 'text', text }],
});

export const persistedTerminalResponse = (outcomeJson: unknown): string | undefined => {
  if (!outcomeJson || typeof outcomeJson !== 'object' || Array.isArray(outcomeJson))
    return undefined;
  const record = outcomeJson as Record<string, unknown>;
  if (typeof record.response === 'string') return record.response;
  return typeof record.question === 'string' ? record.question : undefined;
};

const resolveExecutionError = (
  caught: unknown,
  unconfirmedCommit: boolean,
  controller: AbortController,
) => {
  if (
    unconfirmedCommit ||
    (caught instanceof AgentEngineError && caught.code === 'WORKING_COMMIT_UNCONFIRMED')
  )
    return workingCommitUnconfirmed();
  return controller.signal.reason instanceof AgentEngineError ? controller.signal.reason : caught;
};

const inspectCommitEvidence = async (
  current: AgentRunRecord,
  pageRef: ReturnType<AgentSchemaPage>,
): Promise<WorkingCommitInspection> => {
  return current.resultWorkingVersion && current.resultWorkingHash
    ? {
        disposition: 'committed',
        resultWorkingVersion: current.resultWorkingVersion,
        resultWorkingHash: current.resultWorkingHash,
      }
    : inspectWorkingCommit(current, pageRef).catch((): WorkingCommitInspection => ({
        disposition: 'unconfirmed',
      }));
};
const resolveFailure = (error: unknown, inspection?: WorkingCommitInspection) => {
  if (inspection?.disposition === 'conflict') return workingCommitRecoveryConflict;
  if (inspection?.disposition === 'not_committed')
    return { errorCode: 'TOOL_ERROR', errorMessage: '本次草稿修改未写入，可以重试。' };
  if (error instanceof AgentEngineError)
    return { errorCode: error.code, errorMessage: redactAgentMessage(error.message) };
  return { errorCode: 'INTERNAL_ERROR', errorMessage: 'Agent 运行失败，请重试。' };
};

export class RunSettlement {
  constructor(
    private readonly dependencies: Pick<
      RunExecutorDependencies,
      'runs' | 'runService' | 'conversations'
    >,
  ) {}
  // A thrown request may already have committed Working. Resolve evidence before marking failure.
  async settleAfterError({
    caught,
    unconfirmedCommit,
    controller,
    runId,
    tracker,
    assistantText,
    resultWorkingVersion,
    pageRef,
  }: {
    caught: unknown;
    unconfirmedCommit: boolean;
    controller: AbortController;
    runId: string;
    tracker: RunBudgetController;
    assistantText: string;
    resultWorkingVersion: number | undefined;
    pageRef: ReturnType<AgentSchemaPage>;
  }): Promise<RunResult> {
    const error = resolveExecutionError(caught, unconfirmedCommit, controller);
    const current = await this.dependencies.runs.get(runId);
    const persistedResponse = persistedTerminalResponse(current?.outcomeJson);
    if (current?.status === 'completed') {
      return {
        runId,
        status: 'completed',
        text: persistedResponse ?? assistantText,
        outcome: current.outcome,
        resultWorkingVersion: current.resultWorkingVersion,
      };
    }
    let inspection: WorkingCommitInspection | undefined;
    if (
      current &&
      error instanceof AgentEngineError &&
      error.code === 'WORKING_COMMIT_UNCONFIRMED'
    ) {
      inspection = await inspectCommitEvidence(current, pageRef);
      if (inspection.disposition === 'committed') {
        const outcome = workingCommitOutcome(current);
        const commit = {
          outcome,
          resultWorkingVersion: inspection.resultWorkingVersion,
          resultWorkingHash: inspection.resultWorkingHash,
          recoveredCommit: true as const,
        };
        if (current.status === 'validating')
          await this.dependencies.runService.transition(runId, 'committing', commit);
        return await this.completeRun(
          runId,
          tracker,
          persistedResponse ?? '页面草稿已完成修改。',
          outcome,
          commit,
        );
      }
    }
    const committedWorkingVersion = current?.resultWorkingVersion ?? resultWorkingVersion;
    if (
      !inspection &&
      current?.status === 'deciding' &&
      current.outcome &&
      (persistedResponse || assistantText)
    ) {
      return await this.completeRun(
        runId,
        tracker,
        persistedResponse ?? assistantText,
        current.outcome,
      );
    }
    if (
      !inspection &&
      committedWorkingVersion &&
      current &&
      !['failed', 'cancelled', 'interrupted'].includes(current.status)
    ) {
      if (current.status === 'validating')
        await this.dependencies.runService.transition(runId, 'committing', {
          outcome: workingCommitOutcome(current),
        });
      return await this.completeRun(
        runId,
        tracker,
        assistantText || persistedResponse || '页面草稿已完成修改。',
        workingCommitOutcome(current),
        { resultWorkingVersion: committedWorkingVersion },
      );
    }
    const cancelled =
      (controller.signal.aborted &&
        !(
          controller.signal.reason instanceof AgentEngineError &&
          controller.signal.reason.code === 'TIMEOUT'
        )) ||
      (error instanceof AgentEngineError && error.code === 'CANCELLED');
    const isCancelled = !inspection && cancelled && current?.status === 'cancelling';
    const failure = resolveFailure(error, inspection);
    if (isCancelled) {
      await this.dependencies.runService.transition(runId, 'cancelled');
    } else if (current && !['failed', 'cancelled', 'interrupted'].includes(current.status)) {
      await this.dependencies.runService.transition(runId, 'failed', failure);
    }
    await this.dependencies.conversations.failAssistant(
      runId,
      textContent(isCancelled ? '本次请求已取消。' : `本次请求未完成：${failure.errorMessage}`),
      isCancelled ? 'CANCELLED' : 'AGENT_FAILED',
    );
    await this.persistMetrics(runId, tracker);
    return {
      runId,
      status: isCancelled ? 'cancelled' : 'failed',
      text: assistantText,
    };
  }
  async completeRun(
    runId: string,
    tracker: RunBudgetController,
    text: string,
    outcome?: PageAgentOutcome,
    commit?: { resultWorkingVersion: number; resultWorkingHash?: string; recoveredCommit?: true },
  ): Promise<RunResult> {
    await this.dependencies.conversations.finishAssistant(runId, textContent(text));
    await this.dependencies.runService.transition(runId, 'completed', {
      ...commit,
      ...(outcome ? { outcome } : {}),
    });
    await this.persistMetrics(runId, tracker);
    return {
      runId,
      status: 'completed',
      text,
      ...(outcome ? { outcome } : {}),
      ...(commit ? { resultWorkingVersion: commit.resultWorkingVersion } : {}),
    };
  }

  private async persistMetrics(runId: string, tracker: RunBudgetController): Promise<void> {
    const metrics = tracker.snapshot();
    await this.dependencies.runs.updateMetrics(runId, {
      inputTokens: metrics.inputTokens,
      outputTokens: metrics.outputTokens,
      modelCalls: metrics.modelCalls,
      toolCalls: metrics.toolCalls,
      durationMs: metrics.durationMs,
    });
  }
}
