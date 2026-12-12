import type { AgentRunStatus, PageAgentOutcome } from '@origamix/shared';
import { conflict, notFound } from '../../errors';
import type { AgentRunRecord } from '../persistence/run-repository';
import type { AgentRunStatusPatch, AgentRunStore } from '../persistence/contracts';
import { redactAgentMessage } from '../events/safe-error';
import { workingCommitUnconfirmed } from '../model/agent-engine';

export type WorkingCommitInspection =
  | { disposition: 'committed'; resultWorkingVersion: number; resultWorkingHash: string }
  | { disposition: 'not_committed' | 'conflict' | 'unconfirmed' };

export const workingCommitOutcome = (run: AgentRunRecord): PageAgentOutcome =>
  run.outcome ??
  (run.outcomeJson &&
  typeof run.outcomeJson === 'object' &&
  'answeredQuestion' in run.outcomeJson &&
  run.outcomeJson.answeredQuestion === true
    ? 'changed_and_answered'
    : 'changed');

export const workingCommitRecoveryConflict = {
  errorCode: 'AGENT_COMMIT_RECOVERY_CONFLICT',
  errorMessage: 'Agent 提交回执与当前草稿不一致，请核对页面草稿。',
} as const;

const terminal = new Set<AgentRunStatus>(['completed', 'failed', 'cancelled', 'interrupted']);
const transitions: Record<AgentRunStatus, readonly AgentRunStatus[]> = {
  queued: ['preparing', 'cancelling', 'failed', 'interrupted'],
  preparing: ['reasoning', 'cancelling', 'failed', 'interrupted'],
  reasoning: ['reading', 'deciding', 'cancelling', 'failed', 'interrupted'],
  reading: ['reasoning', 'deciding', 'cancelling', 'failed', 'interrupted'],
  deciding: ['validating', 'completed', 'cancelling', 'failed', 'interrupted'],
  validating: ['repairing', 'committing', 'cancelling', 'failed', 'interrupted'],
  repairing: ['deciding', 'cancelling', 'failed', 'interrupted'],
  committing: ['completed', 'failed', 'interrupted'],
  cancelling: ['cancelled', 'completed', 'failed', 'interrupted'],
  completed: [],
  failed: [],
  cancelled: [],
  interrupted: [],
};

export const canTransitionAgentRun = (from: AgentRunStatus, to: AgentRunStatus): boolean => {
  return transitions[from].includes(to);
};

const redactSafeMessage = (message: string | undefined): string | undefined => {
  if (!message) return undefined;
  return redactAgentMessage(message);
};

export class AgentRunService {
  private transitionListener?: (run: AgentRunRecord) => void;

  constructor(private readonly runs: AgentRunStore) {}

  setTransitionListener(listener: (run: AgentRunRecord) => void): void {
    this.transitionListener = listener;
  }

  async get(runId: string): Promise<AgentRunRecord> {
    return this.require(runId);
  }

  async transition(
    runId: string,
    status: AgentRunStatus,
    patch: {
      resultWorkingVersion?: number;
      resultWorkingHash?: string;
      errorCode?: string;
      errorMessage?: string;
      durationMs?: number;
      outcome?: PageAgentOutcome;
      outcomeJson?: unknown;
      repairAttempts?: number;
      operationCount?: number;
      operationDigest?: string;
      failureStage?: string;
      recoveredCommit?: boolean;
    } = {},
  ): Promise<AgentRunRecord> {
    const current = await this.require(runId);
    if (current.status === status && terminal.has(status)) return current;
    if (!canTransitionAgentRun(current.status, status)) {
      throw conflict(`Agent Run 不能从 ${current.status} 转换到 ${status}`);
    }
    const timestamp = new Date().toISOString();
    const changed = await this.runs.updateStatus(runId, [current.status], {
      status,
      updatedAt: timestamp,
      ...(terminal.has(status) ? { finishedAt: timestamp } : {}),
      ...(status === 'failed' || status === 'interrupted' ? { failureStage: current.status } : {}),
      ...patch,
      ...(patch.errorMessage ? { errorMessage: redactSafeMessage(patch.errorMessage) } : {}),
    });
    if (!changed) {
      const raced = await this.require(runId);
      if (raced.status === status && terminal.has(status)) return raced;
      throw conflict(`Agent Run 状态已从 ${current.status} 变化`);
    }
    const next = await this.require(runId);
    this.transitionListener?.(next);
    return next;
  }

  async recordWorkingCommit(
    runId: string,
    resultWorkingVersion: number,
    resultWorkingHash: string,
  ): Promise<AgentRunRecord> {
    const current = await this.require(runId);
    if (
      current.resultWorkingVersion === resultWorkingVersion &&
      current.resultWorkingHash === resultWorkingHash
    )
      return current;
    if (terminal.has(current.status))
      throw conflict('已结束的 Agent Run 不能记录新的 Working 版本');
    const changed = await this.runs.updateStatus(runId, [current.status], {
      status: current.status,
      resultWorkingVersion,
      resultWorkingHash,
      updatedAt: new Date().toISOString(),
    });
    if (!changed) throw conflict(`Agent Run 状态已从 ${current.status} 变化`);
    return this.require(runId);
  }

  async cancel(runId: string): Promise<AgentRunRecord> {
    const current = await this.require(runId);
    if (current.status === 'cancelled' || current.status === 'cancelling') return current;
    // `committing` means the Working replacement has crossed its durable commit point.
    // Cancellation can no longer truthfully report an unmodified page.
    if (current.status === 'committing') return current;
    if (terminal.has(current.status)) return current;
    const changed = await this.runs.updateStatus(runId, [current.status], {
      status: 'cancelling',
      updatedAt: new Date().toISOString(),
    });
    if (changed) {
      const next = await this.require(runId);
      this.transitionListener?.(next);
      return next;
    }
    const raced = await this.require(runId);
    if (terminal.has(raced.status) || raced.status === 'cancelling') return raced;
    throw conflict(`Agent Run 状态已从 ${current.status} 变化`);
  }

  async findByClientRequest(
    projectId: string,
    pageId: string,
    clientRequestId: string,
  ): Promise<AgentRunRecord | undefined> {
    return this.runs.findByClientRequest(projectId, pageId, clientRequestId);
  }

  async recover(
    inspectCommit: (run: AgentRunRecord) => Promise<WorkingCommitInspection>,
    writeAssistant: (run: AgentRunRecord, patch: AgentRunStatusPatch) => Promise<void>,
  ): Promise<AgentRunRecord[]> {
    const recovered: AgentRunRecord[] = [];
    for (const run of await this.runs.listRecoverable()) {
      const inspection = await inspectCommit(run);
      if (
        inspection.disposition === 'unconfirmed' &&
        run.errorCode === 'WORKING_COMMIT_UNCONFIRMED'
      )
        continue;
      const timestamp = new Date().toISOString();
      const common = { updatedAt: timestamp, finishedAt: timestamp };
      const failureStage = run.failureStage ?? run.status;
      let patch: AgentRunStatusPatch;
      if (inspection.disposition === 'committed') {
        patch = {
          ...common,
          status: 'completed',
          outcome: workingCommitOutcome(run),
          resultWorkingVersion: inspection.resultWorkingVersion,
          resultWorkingHash: inspection.resultWorkingHash,
          recoveredCommit: true,
        };
      } else if (inspection.disposition === 'not_committed') {
        patch = {
          ...common,
          status: 'interrupted',
          errorCode: 'PROCESS_INTERRUPTED',
          errorMessage: '运行被进程重启中断，可由用户发起重试。',
          failureStage,
        };
      } else {
        const unresolved = workingCommitUnconfirmed();
        patch = {
          ...common,
          status: 'failed',
          ...(inspection.disposition === 'conflict'
            ? workingCommitRecoveryConflict
            : { errorCode: unresolved.code, errorMessage: unresolved.message }),
          failureStage,
        };
      }
      // A restart between these writes can retry the idempotent assistant upsert.
      await writeAssistant(run, patch);
      if (await this.runs.updateStatus(run.id, [run.status], patch))
        recovered.push(await this.require(run.id));
    }
    return recovered;
  }

  private async require(id: string): Promise<AgentRunRecord> {
    const run = await this.runs.get(id);
    if (!run) throw notFound('Agent Run 不存在');
    return run;
  }
}
