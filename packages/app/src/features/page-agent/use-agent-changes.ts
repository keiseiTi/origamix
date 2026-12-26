import { useBackendServices } from '@/services/context';
import { useEffect, useState } from 'react';
import type { AgentRun, OrigamixPageSchema } from '@origamix/shared';

export interface AgentBaseline {
  runId: string;
  version: number;
  schema: OrigamixPageSchema;
}

export type AgentChanges =
  | {
      before: OrigamixPageSchema;
      after: OrigamixPageSchema;
    }
  | 'expired'
  | 'unavailable';

// Only attribute an adjacent, confirmed Working write to the Run that started it.
export const useAgentChanges = (
  projectId: string,
  pageId: string,
  conversationId: string | null,
  run: AgentRun | null,
  baseline: AgentBaseline | null,
): AgentChanges | undefined => {
  const { schemaService } = useBackendServices();
  const [result, setResult] = useState<{
    baseline: AgentBaseline;
    hash: string;
    changes: AgentChanges;
  }>();
  const hash = run?.resultWorkingHash;
  const version = run?.resultWorkingVersion;
  const source =
    run &&
    baseline &&
    run.projectId === projectId &&
    run.pageId === pageId &&
    run.conversationId === conversationId &&
    run.status === 'completed' &&
    run.runId === baseline.runId &&
    run.baseWorkingVersion === baseline.version &&
    version === baseline.version + 1
      ? baseline
      : null;
  useEffect(() => {
    if (!source || !hash || (result?.baseline === source && result.hash === hash)) return;
    let active = true;
    const finish = (changes: AgentChanges) => {
      if (active) setResult({ baseline: source, hash, changes });
    };
    void schemaService.workingState(projectId, pageId).then(
      (working) =>
        finish(
          working.workingVersion === version && working.workingHash === hash
            ? { before: source.schema, after: working.schema }
            : 'expired',
        ),
      () => finish('unavailable'),
    );
    return () => {
      active = false;
    };
  }, [source, hash, version, pageId, projectId, result, schemaService]);
  return source && result?.baseline === source && result.hash === hash ? result.changes : undefined;
};
