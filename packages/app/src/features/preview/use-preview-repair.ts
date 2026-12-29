import { errorMessage } from '@/lib/error-message';
import { useState } from 'react';
import type { RuntimeObservation } from '@origamix/runtime';
import {
  equalJson,
  type AgentRun,
  type AgentMessage,
  type PagePreviewSnapshot,
  type RuntimeRepairEvidence,
} from '@origamix/shared';
import { findRepairReplay } from './runtime-repair';

export type PreviewRepairAgent = {
  activity: 'idle' | 'running' | 'unknown';
  run: AgentRun | null;
  messages: AgentMessage[];
  submit: (evidence: RuntimeRepairEvidence, version: number) => Promise<void>;
};

export const usePreviewRepair = (
  repairAgent: PreviewRepairAgent | undefined,
  displayedSnapshot: PagePreviewSnapshot | null,
  records: RuntimeObservation[],
) => {
  const [repair, setRepair] = useState<RuntimeRepairEvidence | null>(null);
  const [linkedRun, setLinkedRun] = useState<AgentRun | null>(null);
  const [repairError, setRepairError] = useState<string | null>(null);
  const [repairSubmitting, setRepairSubmitting] = useState(false);
  const [verifiedReplay, setVerifiedReplay] = useState<{
    evidence: RuntimeRepairEvidence;
    snapshotId: string;
    executionId: number;
  } | null>(null);
  const agentRun = repairAgent?.run;
  const matchingRun =
    repair &&
    agentRun &&
    repairAgent?.messages.some(
      (message) =>
        message.messageId === agentRun.userMessageId &&
        message.content.blocks.some(
          (block) => block.type === 'runtime_repair' && equalJson(block, repair),
        ),
    )
      ? agentRun
      : null;
  if (matchingRun && matchingRun !== linkedRun) setLinkedRun(matchingRun);
  const repairRun = matchingRun ?? linkedRun;
  const repairedVersion = repairRun?.resultWorkingVersion;
  const onRepairedSnapshot = Boolean(
    repairedVersion &&
    displayedSnapshot &&
    displayedSnapshot.snapshotId !== repair?.snapshotId &&
    displayedSnapshot.workingVersion === repairedVersion &&
    displayedSnapshot.hash === repairRun?.resultWorkingHash,
  );
  const replay = repair && onRepairedSnapshot ? findRepairReplay(repair, records) : undefined;
  const verified = Boolean(
    verifiedReplay &&
    verifiedReplay.evidence === repair &&
    verifiedReplay.snapshotId === displayedSnapshot?.snapshotId &&
    onRepairedSnapshot,
  );
  const submitRepair = async (evidence: RuntimeRepairEvidence, version: number) => {
    if (!repairAgent || repairSubmitting || repairAgent.activity !== 'idle') return;
    setRepair(evidence);
    setLinkedRun(null);
    setRepairError(null);
    setVerifiedReplay(null);
    setRepairSubmitting(true);
    try {
      await repairAgent.submit(evidence, version);
    } catch (reason) {
      setRepairError(errorMessage(reason, '修复请求待确认，请查看 Agent 对话。'));
    } finally {
      setRepairSubmitting(false);
    }
  };

  return {
    repair,
    repairRun,
    repairedVersion,
    onRepairedSnapshot,
    replay,
    verified,
    verifiedReplay,
    repairError,
    repairSubmitting,
    submitRepair,
    setVerifiedReplay,
  };
};
