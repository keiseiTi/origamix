import { actorKey } from '../../actor';
import { PROJECT_EXECUTION_MINUTES } from '../model/run-budget';
import { equalJson } from '@origamix/shared';
import type { ProjectAgentRun } from '@origamix/shared';
import { ApiError, conflict, invalid } from '../../errors';
import type { DiagnosticLogger } from '../../logging/logger';
import type { createProjectAgent } from './planning/project-agent';
import type { createProjectAgentTools } from './steps/project-agent-tools';
import type { ProjectAgentRepository } from './persistence/project-agent-repository';

export interface ProjectAgentDependencies {
  captureModel?: () => <T>(action: () => T) => T;
  repository: ProjectAgentRepository;
  authorize: (projectId: string) => Promise<unknown>;
  answer: ReturnType<typeof createProjectAgent>;
  tools?: ReturnType<typeof createProjectAgentTools>;
  logger?: DiagnosticLogger;
}
export const nextUpdatedAt = (run: ProjectAgentRun): string =>
  new Date(Math.max(Date.now(), Date.parse(run.updatedAt) + 1)).toISOString();

const resolveRunStatus = ({ steps, result }: ProjectAgentRun): ProjectAgentRun['status'] => {
  if (steps.some((step) => step.status === 'awaiting_confirmation')) return 'awaiting_confirmation';
  if (result?.clarification || steps.some((step) => step.status === 'awaiting_clarification'))
    return 'awaiting_clarification';
  if (steps.some((step) => step.status === 'failed')) return 'failed';
  return 'completed';
};
export const createProjectExecution = ({
  captureModel,
  repository,
  answer,
  tools,
  logger,
}: ProjectAgentDependencies) => {
  type ActiveRun = {
    owner: string;
    withModel?: <T>(action: () => T) => T;
    runId: string;
    controller: AbortController;
    done: Promise<void>;
    settlement?: { outcome: ProjectAgentRun; previous: ProjectAgentRun; pending?: Promise<void> };
  };
  const active = new Map<string, ActiveRun>();
  const mutating = new Set<string>();
  let closing = false;

  const wasWritten = async (next: ProjectAgentRun): Promise<boolean> =>
    equalJson(await repository.get(next.projectId, next.runId), JSON.parse(JSON.stringify(next)));

  const checkpoint = async (next: ProjectAgentRun, previous: ProjectAgentRun) => {
    const written = await repository.finish(next, previous).catch(async (error: unknown) => {
      if (await wasWritten(next)) return true;
      throw error;
    });
    if (!written) throw conflict('项目运行已变化，请刷新后重试');
  };

  const preparePlan = async (
    session: ReturnType<typeof createRunSession>,
    history: Parameters<typeof answer>[0]['history'],
    signal: AbortSignal,
    onUsage: (usage: NonNullable<ProjectAgentRun['usage']>[number]) => void,
  ) => {
    const run = session.current;
    const { plan, ...result } = await answer(
      {
        projectId: run.projectId,
        message: run.clarificationResponse?.message
          ? `原请求：${run.message}
用户补充：${run.clarificationResponse.message}`
          : run.message,
        reviewPlan: Boolean(run.planReview),
        selectedPageId: run.clarificationResponse?.pageId,
        history,
        onUsage,
      },
      signal,
    );
    signal.throwIfAborted();
    if (plan && !tools) throw invalid('项目执行工具不可用');
    const steps =
      plan && tools
        ? await tools.prepare(run.projectId, plan, run.clarificationResponse?.pageId)
        : [];
    await session.save({ result, steps });
  };
  const execute = async (
    run: ProjectAgentRun,
    history: Parameters<typeof answer>[0]['history'],
    task: ActiveRun,
  ) => {
    // Only count active execution. A user clarification or confirmation starts
    // a new window, and completed steps remain protected by durable checkpoints.
    const startedAt = Date.now();
    const deadline = new ApiError(
      `项目任务执行超过 ${PROJECT_EXECUTION_MINUTES} 分钟，请核对已完成步骤后继续`,
      504,
    );
    const timer = setTimeout(
      () => task.controller.abort(deadline),
      PROJECT_EXECUTION_MINUTES * 60_000,
    );
    const usageEntries = [...(run.usage ?? [])];
    let inputTokens = 0;
    let outputTokens = 0;
    const onUsage = (usage: NonNullable<ProjectAgentRun['usage']>[number]) => {
      if (usage.pageRunId && usageEntries.some((entry) => entry.pageRunId === usage.pageRunId))
        return;
      usageEntries.push(usage);
      inputTokens += usage.inputTokens;
      outputTokens += usage.outputTokens;
    };

    const session = createRunSession(run, checkpoint, usageEntries);
    const signal = task.controller.signal;
    let outcome: Pick<ProjectAgentRun, 'status' | 'error'>;
    try {
      if (!run.steps.length) {
        await preparePlan(session, history, signal, onUsage);
      }

      const { planReview, steps } = session.current;
      const reviewing = steps.length > 0 && planReview && !planReview.decision;
      if (!reviewing) await executePendingSteps(session, tools, signal, onUsage);
      signal.throwIfAborted();
      outcome = { status: reviewing ? 'awaiting_confirmation' : resolveRunStatus(session.current) };
    } catch (error) {
      outcome =
        task.controller.signal.reason === deadline
          ? { status: 'failed', error: deadline.message }
          : task.controller.signal.aborted
            ? { status: 'cancelled' }
            : {
                status: 'failed',
                error: error instanceof ApiError ? error.message : '项目助手运行失败，请重试',
              };
    }
    clearTimeout(timer);
    let currentRun = session.current;
    const previous = currentRun;
    if (task.controller.signal.reason === deadline) {
      // Keep any child receipt for reconciliation on explicit resume.
      currentRun = {
        ...currentRun,
        steps: currentRun.steps.map((step) =>
          step.status === 'running'
            ? { ...step, status: 'failed', errorCode: 'TIMEOUT', message: deadline.message }
            : step,
        ),
      };
    }
    task.settlement = {
      outcome: {
        ...currentRun,
        ...(usageEntries.length ? { usage: usageEntries } : {}),
        ...outcome,
        updatedAt: nextUpdatedAt(currentRun),
      },
      previous,
    };
    try {
      await persistOutcome(task);
      logger?.info({
        event: 'project_agent.execution',
        runId: run.runId,
        status: outcome.status,
        durationMs: Date.now() - startedAt,
        inputTokens,
        outputTokens,
      });
    } catch {
      logger?.error({ event: 'project_agent.finish_failed', runId: run.runId });
    }
  };

  const persistOutcome = (task: ActiveRun): Promise<void> | undefined => {
    const settlement = task.settlement;
    if (!settlement) return;
    const { outcome, previous } = settlement;
    settlement.pending ??= repository
      .finish(outcome, previous)
      .then(() => {
        // A conditional miss means the row no longer belongs to this execution.
        if (active.get(outcome.projectId) === task) active.delete(outcome.projectId);
      })
      .catch((error: unknown) => {
        settlement.pending = undefined;
        throw error;
      });
    return settlement.pending;
  };

  const reserve = (projectId: string, runId: string) => {
    if (closing || mutating.has(projectId) || active.has(projectId))
      throw conflict('当前项目暂时无法启动新对话');
    let complete = () => {};
    const done = new Promise<void>((resolve) => {
      complete = resolve;
    });
    const task: ActiveRun = {
      owner: actorKey(),
      withModel: captureModel?.(),
      runId,
      controller: new AbortController(),
      done,
    };
    active.set(projectId, task);
    const release = () => {
      if (active.get(projectId) === task) active.delete(projectId);
      complete();
    };
    return { task, complete, release };
  };

  const ownedTask = (projectId: string) => {
    const task = active.get(projectId);
    return task?.owner === actorKey() ? task : undefined;
  };
  return {
    reserve,
    checkpoint,
    execute: (
      run: ProjectAgentRun,
      history: Parameters<typeof answer>[0]['history'],
      task: ActiveRun,
    ) => {
      const start = () => execute(run, history, task);
      return task.withModel ? task.withModel(start) : start();
    },
    activeRunId: (projectId: string) => ownedTask(projectId)?.runId,
    cancelIfActive: (projectId: string, runId: string) => {
      const task = ownedTask(projectId);
      if (task?.runId === runId) task.controller.abort();
    },
    persistIfActive: (projectId: string, runId: string) => {
      const task = ownedTask(projectId);
      if (task?.runId === runId) return persistOutcome(task);
    },
    shutdown: async () => {
      closing = true;
      for (const task of active.values()) task.controller.abort();
      await Promise.all([...active.values()].map(({ done }) => done));
    },
    withIdleProject: async (projectId: string, mutate: () => Promise<void>) => {
      if (closing || active.has(projectId) || mutating.has(projectId))
        throw conflict('请先停止项目助手');
      mutating.add(projectId);
      try {
        await mutate();
      } finally {
        mutating.delete(projectId);
      }
    },
  };
};
export type ProjectExecution = ReturnType<typeof createProjectExecution>;

type Checkpoint = (next: ProjectAgentRun, previous: ProjectAgentRun) => Promise<void>;
const createRunSession = (
  run: ProjectAgentRun,
  checkpoint: Checkpoint,
  usageEntries: NonNullable<ProjectAgentRun['usage']>,
) => {
  let current = run;
  const save = async (patch: Partial<ProjectAgentRun>) => {
    const next = {
      ...current,
      ...(usageEntries.length ? { usage: [...usageEntries] } : {}),
      ...patch,
      updatedAt: nextUpdatedAt(current),
    };
    await checkpoint(next, current);
    current = next;
  };
  const saveStep = (step: ProjectAgentRun['steps'][number]) =>
    save({ steps: current.steps.map((item) => (item.stepId === step.stepId ? step : item)) });

  return {
    get current() {
      return current;
    },
    save,
    saveStep,
  };
};

const executePendingSteps = async (
  session: ReturnType<typeof createRunSession>,
  tools: ProjectAgentDependencies['tools'],
  signal: AbortSignal,
  onUsage: (usage: NonNullable<ProjectAgentRun['usage']>[number]) => void,
) => {
  const { saveStep } = session;
  for (const step of session.current.steps) {
    if (step.status === 'completed' || step.status === 'skipped') continue;
    if (!tools) throw invalid('项目执行工具不可用');
    signal.throwIfAborted();
    const executing = { ...step, status: 'running' as const };
    await saveStep(executing);
    try {
      const settled = await tools.execute(session.current, executing, saveStep, signal, onUsage);
      await saveStep(settled);
      if (settled.status !== 'completed') break;
    } catch (error) {
      const latest = session.current.steps.find(({ stepId }) => stepId === step.stepId) ?? step;
      if (signal.aborted) throw error;
      await saveStep({
        ...latest,
        status: 'failed',
        ...(latest.kind === 'delete_page' && error instanceof ApiError && error.statusCode === 409
          ? { errorCode: 'DELETE_CONFIRMATION_RECHECK' }
          : {}),
        message: error instanceof ApiError ? error.message : '项目步骤执行失败，请重试',
      });
      break;
    }
  }
};
