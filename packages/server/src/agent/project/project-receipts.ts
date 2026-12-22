import { createHash } from 'node:crypto';
import { isAgentCommitRetryBlocked, type ProjectAgentRun } from '@origamix/shared';
import { conflict } from '../../errors';
import type { SchemaPageRef } from '../../schema/schema-contracts';
import { getRevisionSaveStates } from '../../schema/schema-service';
import { isTerminalRunStatus, type AgentRunStore } from '../persistence/contracts';

type Step = ProjectAgentRun['steps'][number];
export const projectStepKey = (run: ProjectAgentRun, step: Step) =>
  createHash('sha256')
    .update(JSON.stringify([run.projectId, run.runId, step.stepId]))
    .digest('hex')
    .slice(0, 32);

export const createProjectReceipts = (
  resolvePage: (projectId: string, pageId: string) => SchemaPageRef,
  pageRuns: Pick<AgentRunStore, 'get'>,
) => {
  const projectRunReceipts = async (runs: ProjectAgentRun[]) => {
    const groups = new Map<
      string,
      {
        projectId: string;
        pageId: string;
        checks: { schemaHash: string; since: string; step: Step }[];
      }
    >();
    const result = runs.map((run) => ({ ...run, steps: run.steps.map((step) => ({ ...step })) }));
    for (const run of result) {
      for (const step of run.steps) {
        const receipt = step.receipt;
        if (!receipt?.workingHash || receipt.saveState === 'saved') continue;
        const key = JSON.stringify([run.projectId, receipt.pageId]);
        let group = groups.get(key);
        if (!group) {
          group = { projectId: run.projectId, pageId: receipt.pageId, checks: [] };
          groups.set(key, group);
        }
        group.checks.push({ schemaHash: receipt.workingHash, since: run.createdAt, step });
      }
    }
    await Promise.all(
      [...groups.values()].map(async ({ projectId, pageId, checks }) => {
        let states: Awaited<ReturnType<typeof getRevisionSaveStates>>;
        try {
          states = await getRevisionSaveStates(resolvePage(projectId, pageId), checks);
        } catch {
          states = [];
        }
        checks.forEach(({ step }, index) => {
          if (step.receipt)
            step.receipt = { ...step.receipt, saveState: states[index] ?? 'review' };
        });
      }),
    );
    return result;
  };
  const projectReceipts = async (run: ProjectAgentRun) => (await projectRunReceipts([run]))[0]!;

  return {
    projectReceipts,
    projectRunReceipts,
    // The parent deadline may have fired before it observed child settlement.
    // An active or successful child must be reconciled through the existing admission.
    needsNewAttempt: async (run: ProjectAgentRun, step: Step) => {
      if (step.kind !== 'run_page_agent' || !step.receipt?.pageRunId) return false;
      const child = await pageRuns.get(step.receipt.pageRunId);
      if (
        !child ||
        child.projectId !== run.projectId ||
        child.pageId !== step.receipt.pageId ||
        child.conversationId !== step.receipt.pageConversationId
      )
        throw conflict('无法核对页面任务，请刷新后重试');
      if (isAgentCommitRetryBlocked(child.errorCode)) throw conflict('页面草稿提交结果尚未确认');
      return (
        child.clientRequestId === `project_${projectStepKey(run, step)}_${step.attempt ?? 0}` &&
        isTerminalRunStatus(child.status) &&
        !child.resultWorkingVersion &&
        (child.status !== 'completed' || child.outcome === 'refused')
      );
    },
    canRetry: (step: Step) => !isAgentCommitRetryBlocked(step.errorCode),
  };
};
