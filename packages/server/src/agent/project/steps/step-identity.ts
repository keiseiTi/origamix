import { actorNamespace } from '../../../actor';
import { createHash } from 'node:crypto';
import type { ProjectAgentRun } from '@origamix/shared';
type Step = ProjectAgentRun['steps'][number];
// These keys survive restarts. Keep their format stable across retries and history lookups.
export const projectStepKey = (
  run: Pick<ProjectAgentRun, 'projectId' | 'runId'>,
  step: Pick<Step, 'stepId'>,
) =>
  createHash('sha256')
    .update(JSON.stringify([...actorNamespace(), run.projectId, run.runId, step.stepId]))
    .digest('hex')
    .slice(0, 32);

export const pageRequestId = (run: ProjectAgentRun, step: Step, attempt = step.attempt ?? 0) =>
  `project_${projectStepKey(run, step)}_${attempt}`;
export const parsePageRequestId = (id: string) => {
  const match = /^project_([a-f0-9]{32})_(\d+)$/.exec(id);
  return match ? { key: match[1], attempt: Number(match[2]) } : undefined;
};
