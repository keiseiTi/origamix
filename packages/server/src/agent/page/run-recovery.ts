import type { DiagnosticLogger } from '../../logging/logger';
import type {
  AgentRunStore,
  AgentRunRecord,
  AgentConversations,
  AgentProjects,
  AgentSchemaPage,
} from '../persistence/contracts';
import { AgentRunService, type WorkingCommitInspection } from './run-service';
import type { SchemaPageRef } from '../../schema/schema-contracts';
import { getAgentWorkingCommitEvidence, requireFileSchemaPage } from '../../schema/schema-service';

const responseFromOutcome = (value: unknown): string | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const response = (value as { response?: unknown }).response;
  return typeof response === 'string' && response ? response : undefined;
};

export const inspectWorkingCommit = async (
  run: AgentRunRecord,
  page: SchemaPageRef,
): Promise<WorkingCommitInspection> => {
  if (!run.operationDigest) return { disposition: 'not_committed' };
  const evidence = await getAgentWorkingCommitEvidence(page, run.id);
  if (!evidence) return { disposition: 'not_committed' };
  const { receipt, working } = evidence;
  if (
    receipt.version !== 1 ||
    receipt.runId !== run.id ||
    receipt.projectId !== run.projectId ||
    receipt.pageId !== run.pageId ||
    receipt.baseWorkingVersion !== run.baseWorkingVersion ||
    receipt.operationDigest !== run.operationDigest
  )
    return { disposition: 'conflict' };

  if (
    (working.workingVersion === receipt.resultWorkingVersion &&
      working.workingHash === receipt.resultWorkingHash) ||
    // MySQL commits the receipt and Working together. A later edit cannot invalidate that receipt.
    (page.withPersistence &&
      receipt.state === 'committed' &&
      working.workingVersion > receipt.resultWorkingVersion)
  ) {
    return {
      disposition: 'committed',
      resultWorkingVersion: receipt.resultWorkingVersion,
      resultWorkingHash: receipt.resultWorkingHash,
    };
  }
  if (receipt.state === 'prepared' && working.workingVersion === receipt.baseWorkingVersion)
    return { disposition: 'not_committed' };
  return { disposition: 'conflict' };
};

/**
 * Reconciles durable Run state during Server startup. It only inspects already
 * committed Schema state and never resumes a provider request.
 */
export const recoverAgentRunsOnStartup = async (
  runs: AgentRunStore,
  projects: AgentProjects,
  conversations: Pick<AgentConversations, 'finishAssistant' | 'failAssistant'>,
  resolvePage?: AgentSchemaPage,
  logger?: DiagnosticLogger,
): Promise<void> => {
  const service = new AgentRunService(runs);
  const recovered = await service.recover(
    async (run) => {
      if (!run.operationDigest) return { disposition: 'not_committed' };
      try {
        const pageRef =
          resolvePage?.(run.projectId, run.pageId) ??
          requireFileSchemaPage(
            await projects.getProject(run.projectId),
            await projects.getPage(run.projectId, run.pageId),
          );
        return await inspectWorkingCommit(run, pageRef);
      } catch {
        return { disposition: 'unconfirmed' };
      }
    },
    async (run, patch) => {
      if (patch.status === 'completed') {
        await conversations.finishAssistant(run.id, {
          version: '1',
          blocks: [
            {
              type: 'text',
              text: responseFromOutcome(run.outcomeJson) ?? '页面草稿已完成修改。',
            },
          ],
        });
      } else {
        await conversations.failAssistant(
          run.id,
          {
            version: '1',
            blocks: [{ type: 'text', text: patch.errorMessage ?? 'Agent 运行已中断。' }],
          },
          patch.errorCode ?? 'PROCESS_INTERRUPTED',
        );
      }
    },
  );
  for (const run of recovered) {
    logger?.[run.recoveredCommit ? 'info' : 'warn']({
      event: 'agent.run.recovered',
      runId: run.id,
      status: run.status,
      recoveredCommit: run.recoveredCommit,
      resultWorkingVersion: run.resultWorkingVersion,
      errorCode: run.errorCode,
    });
  }
};
