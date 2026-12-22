import { projectAgentService } from '@/services/project-agent';
import { isMutationRejected } from '@/services/request';
import { usePendingOperations, type ProjectRunAction } from '@/store/pending-operations';
import type { ProjectAgentRun } from '@origamix/shared';
import { projectTaskUpdates } from './project-page-task';

const hasAdvanced = (action: ProjectRunAction, run: ProjectAgentRun) =>
  run.updatedAt > action.before ||
  (action.kind === 'resume'
    ? run.resumeRequests?.some(({ id }) => id === action.input.submissionId)
    : run.steps.some(
        ({ confirmation }) =>
          confirmation?.operationId === action.input.operationId && Boolean(confirmation.decision),
      ));

export const observeProjectRunAction = async (action: ProjectRunAction, signal?: AbortSignal) => {
  const run = await projectAgentService.getRun(action.input.projectId, action.input.runId, signal);
  signal?.throwIfAborted();
  if (run.updatedAt < action.before) throw new Error('项目运行状态尚未同步，请重试');
  const operations = usePendingOperations.getState();
  if (operations.projectRunActions[action.input.projectId] === action && hasAdvanced(action, run)) {
    operations.finishProjectRunAction(action, true);
    projectTaskUpdates.setState({ run });
    return run;
  }
};

export const sendProjectRunAction = async (
  action: ProjectRunAction,
  retry: boolean,
  signal?: AbortSignal,
) => {
  const operations = usePendingOperations.getState();
  const previous = operations.projectRunActions[action.input.projectId];
  if (
    operations.projectAgents[action.input.projectId] ||
    (retry ? previous !== action || previous.inFlight : previous)
  )
    throw new Error('上一项项目操作的结果尚未确认');

  const inFlight = { ...action, inFlight: true };
  operations.setProjectRunAction(inFlight);
  let attempted = false;
  try {
    if (retry) {
      const run = await observeProjectRunAction(inFlight, signal);
      if (run) return run;
    }
    signal?.throwIfAborted();
    attempted = true;
    const run =
      action.kind === 'resume'
        ? await projectAgentService.resume(action.input, signal)
        : await projectAgentService.decide(action.input, signal);
    signal?.throwIfAborted();
    operations.finishProjectRunAction(inFlight, true);
    projectTaskUpdates.setState({ run });
    return run;
  } catch (error) {
    operations.finishProjectRunAction(inFlight, attempted && isMutationRejected(error));
    throw error;
  }
};
