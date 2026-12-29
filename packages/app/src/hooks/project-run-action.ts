import type { BackendServices } from '@/services/backend';
import { nanoid } from 'nanoid';

import { isMutationRejected } from '@/services/request';
import type { ProjectRunAction } from '@/store/pending-operations';
import type { ProjectAgentRun } from '@origamix/shared';
import type { Workbench } from '@/store/workbench';

const hasAdvanced = (action: ProjectRunAction, run: ProjectAgentRun) =>
  run.updatedAt > action.before ||
  (action.kind === 'resume'
    ? run.resumeRequests?.some(({ id }) => id === action.input.submissionId)
    : run.steps.some(
        ({ confirmation }) =>
          confirmation?.operationId === action.input.operationId && Boolean(confirmation.decision),
      ));

export const observeProjectRunAction = async (
  workbench: Workbench,
  projectAgentService: BackendServices['projectAgentService'],
  action: ProjectRunAction,
  signal?: AbortSignal,
) => {
  const run = await projectAgentService.getRun(action.input.projectId, action.input.runId, signal);
  signal?.throwIfAborted();
  if (run.updatedAt < action.before) throw new Error('项目运行状态尚未同步，请重试');
  const operations = workbench.usePendingOperations.getState();
  if (operations.projectRunActions[action.input.projectId] === action && hasAdvanced(action, run)) {
    operations.finishProjectRunAction(action, true);
    workbench.projectTaskUpdates.setState({ run });
    return run;
  }
};

export const sendProjectRunAction = async (
  workbench: Workbench,
  projectAgentService: BackendServices['projectAgentService'],
  action: ProjectRunAction,
  retry: boolean,
  signal?: AbortSignal,
) => {
  const operations = workbench.usePendingOperations.getState();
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
      const run = await observeProjectRunAction(workbench, projectAgentService, inFlight, signal);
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
    workbench.projectTaskUpdates.setState({ run });
    return run;
  } catch (error) {
    operations.finishProjectRunAction(inFlight, attempted && isMutationRejected(error));
    throw error;
  }
};

// A delegated failure belongs to its parent step, even when retried from the page tab.
export const retryDelegatedPageRun = async (
  workbench: Workbench,
  projectAgentService: BackendServices['projectAgentService'],
  projectId: string,
  runId: string,
  retryRunId: string,
  current: () => boolean,
) => {
  if (workbench.usePendingOperations.getState().projectRunActions[projectId])
    throw new Error('请先在项目对话中确认上一项操作的结果');
  const run = await projectAgentService.getRun(projectId, runId);
  if (!current()) return;
  if (
    !['failed', 'interrupted', 'cancelled'].includes(run.status) ||
    run.steps.find((step) => step.status !== 'completed' && step.status !== 'skipped')?.receipt
      ?.pageRunId !== retryRunId
  )
    throw new Error('页面任务已更新，请查看最新状态');
  await sendProjectRunAction(
    workbench,
    projectAgentService,
    {
      kind: 'resume',
      before: run.updatedAt,
      inFlight: false,
      input: {
        projectId,
        runId,
        expectedPageRunId: retryRunId,
        submissionId: nanoid(),
      },
    },
    false,
  );
};
