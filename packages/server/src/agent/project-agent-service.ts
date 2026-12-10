import { createHash } from 'node:crypto';
import { equalJson } from '@origamix/shared';
import type {
  ProjectAgentDecision,
  ProjectAgentResume,
  ProjectAgentRun,
  ProjectAgentStart,
} from '@origamix/shared';
import { ApiError, conflict, invalid, notFound } from '../errors';
import type { DiagnosticLogger } from '../logging/logger';
import type { createProjectAgent } from './project-agent';
import type { createProjectAgentTools } from './project-agent-tools';
import type { ProjectAgentRepository } from './project-agent-repository';

const nextUpdatedAt = (run: ProjectAgentRun): string =>
  new Date(Math.max(Date.now(), Date.parse(run.updatedAt) + 1)).toISOString();

export const createProjectAgentService = ({
  repository,
  authorize,
  answer,
  tools,
  logger,
}: {
  repository: ProjectAgentRepository;
  authorize: (projectId: string) => Promise<unknown>;
  answer: ReturnType<typeof createProjectAgent>;
  tools?: ReturnType<typeof createProjectAgentTools>;
  logger?: DiagnosticLogger;
}) => {
  type ActiveRun = {
    runId: string;
    controller: AbortController;
    done: Promise<void>;
    settlement?: { outcome: ProjectAgentRun; previous: ProjectAgentRun; pending?: Promise<void> };
  };
  const active = new Map<string, ActiveRun>();
  const deleting = new Set<string>();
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

  const execute = async (
    run: ProjectAgentRun,
    history: Parameters<typeof answer>[0]['history'],
    task: ActiveRun,
  ) => {
    let working = run;
    const save = async (patch: Partial<ProjectAgentRun>) => {
      const next = { ...working, ...patch, updatedAt: nextUpdatedAt(working) };
      await checkpoint(next, working);
      working = next;
    };
    const saveStep = (step: ProjectAgentRun['steps'][number]) =>
      save({ steps: working.steps.map((item) => (item.stepId === step.stepId ? step : item)) });
    let outcome: Pick<ProjectAgentRun, 'status' | 'error'>;
    try {
      if (!working.steps.length) {
        const { plan, ...result } = await answer(
          {
            projectId: run.projectId,
            message: run.clarificationResponse?.message
              ? `原请求：${run.message}
用户补充：${run.clarificationResponse.message}`
              : run.message,
            selectedPageId: run.clarificationResponse?.pageId,
            history,
          },
          task.controller.signal,
        );
        task.controller.signal.throwIfAborted();
        if (plan && !tools) throw invalid('项目执行工具不可用');
        const steps =
          plan && tools
            ? await tools.prepare(run.projectId, plan, run.clarificationResponse?.pageId)
            : [];
        await save({ result, steps });
      }
      for (const step of working.steps) {
        if (step.status === 'completed') continue;
        if (!tools) throw invalid('项目执行工具不可用');
        task.controller.signal.throwIfAborted();
        const executing = { ...step, status: 'running' as const };
        await saveStep(executing);
        try {
          const settled = await tools.execute(working, executing, saveStep, task.controller.signal);
          await saveStep(settled);
          if (settled.status !== 'completed') break;
        } catch (error) {
          const latest = working.steps.find(({ stepId }) => stepId === step.stepId) ?? step;
          if (task.controller.signal.aborted) throw error;
          await saveStep({
            ...latest,
            status: 'failed',
            ...(latest.kind === 'delete_page' &&
            error instanceof ApiError &&
            error.statusCode === 409
              ? { errorCode: 'DELETE_CONFIRMATION_RECHECK' }
              : {}),
            message: error instanceof ApiError ? error.message : '项目步骤执行失败，请重试',
          });
          break;
        }
      }
      task.controller.signal.throwIfAborted();
      outcome = {
        status: working.steps.some((step) => step.status === 'awaiting_confirmation')
          ? 'awaiting_confirmation'
          : working.result?.clarification ||
              working.steps.some((step) => step.status === 'awaiting_clarification')
            ? 'awaiting_clarification'
            : working.steps.some((step) => step.status === 'failed')
              ? 'failed'
              : 'completed',
      };
    } catch (error) {
      outcome = task.controller.signal.aborted
        ? { status: 'cancelled' }
        : {
            status: 'failed',
            error: error instanceof ApiError ? error.message : '项目助手运行失败，请重试',
          };
    }
    task.settlement = {
      outcome: { ...working, ...outcome, updatedAt: nextUpdatedAt(working) },
      previous: working,
    };
    try {
      await persistOutcome(task);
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
    if (closing || deleting.has(projectId) || active.has(projectId))
      throw conflict('当前项目暂时无法启动新对话');
    let complete = () => {};
    const done = new Promise<void>((resolve) => {
      complete = resolve;
    });
    const task: ActiveRun = { runId, controller: new AbortController(), done };
    active.set(projectId, task);
    const release = () => {
      if (active.get(projectId) === task) active.delete(projectId);
      complete();
    };
    return { task, complete, release };
  };

  const context = (runs: ProjectAgentRun[]) =>
    runs
      .filter((item) => item.result && item.status === 'completed')
      .slice(-4)
      .flatMap((item) => [
        { role: 'user' as const, text: item.message },
        {
          role: 'assistant' as const,
          text: [
            item.result?.text,
            ...item.steps
              .filter((step) => step.status === 'completed' && step.receipt)
              .map((step) => `${step.kind}: ${step.receipt?.pageId}`),
          ].join('\n'),
        },
      ]);

  const start = async (body: ProjectAgentStart) => {
    const { projectId, clientRequestId: runId, message } = body;
    const conversationId = body.conversationId ?? runId;
    if (!message.trim()) throw invalid('请输入项目问题');
    await authorize(projectId);
    const previous = await repository.get(projectId, runId);
    if (previous) {
      if (previous.message !== message || previous.conversationId !== conversationId)
        throw conflict('请求标识已用于其他消息');
      return previous;
    }
    const { task, complete, release } = reserve(projectId, runId);
    try {
      await authorize(projectId);
      const retained = await repository.get(projectId, runId);
      if (retained) {
        release();
        if (retained.message !== message || retained.conversationId !== conversationId)
          throw conflict('请求标识已用于其他消息');
        return retained;
      }
      const runs = body.conversationId ? await repository.list(projectId, conversationId) : [];
      if (body.conversationId && !runs.length) throw notFound('项目对话不存在');
      task.controller.signal.throwIfAborted();
      const createdAt = new Date().toISOString();
      const run: ProjectAgentRun = {
        runId,
        projectId,
        conversationId,
        message,
        status: 'running',
        steps: [],
        createdAt,
        updatedAt: createdAt,
      };
      await repository.insert(run);
      void execute(run, context(runs), task).finally(complete);
      return run;
    } catch (error) {
      release();
      throw error;
    }
  };

  const getRun = async (projectId: string, runId: string) => {
    await authorize(projectId);
    const task = active.get(projectId);
    if (task?.runId === runId) await persistOutcome(task);
    const run = await repository.get(projectId, runId);
    if (!run) throw notFound('项目运行记录不存在');
    return tools ? tools.projectReceipts(run) : run;
  };

  return {
    start,
    getRun,
    resume: async (body: ProjectAgentResume) => {
      const { projectId, runId, submissionId, pageId, optionId, newPage } = body;
      await authorize(projectId);
      const run = await repository.get(projectId, runId);
      if (!run) throw notFound('项目运行记录不存在');
      const hash = createHash('sha256')
        .update(JSON.stringify([pageId, optionId, body.message, newPage?.name, newPage?.slug]))
        .digest('hex');
      const retained = run.resumeRequests?.find((entry) => entry.id === submissionId);
      if (retained) {
        if (retained.hash !== hash) throw conflict('继续请求标识已用于其他选择');
        return run;
      }
      if ((run.resumeRequests?.length ?? 0) >= 100) throw conflict('此运行的继续次数已达上限');

      if (run.steps.some((step) => step.confirmation?.decision === 'reject'))
        throw conflict('该删除请求已拒绝');
      if (!['awaiting_clarification', 'failed', 'interrupted', 'cancelled'].includes(run.status))
        throw conflict('项目运行当前无法继续');
      const { task, complete, release } = reserve(projectId, runId);
      try {
        const previous = await repository.get(projectId, runId);
        const previousRequest = previous?.resumeRequests?.find(
          (entry) => entry.id === submissionId,
        );
        if (previous && previousRequest) {
          if (previousRequest.hash !== hash) throw conflict('继续请求标识已用于其他选择');
          release();
          return previous;
        }
        if (!previous || previous.updatedAt !== run.updatedAt || previous.status !== run.status)
          throw conflict('项目运行已变化，请刷新后重试');
        const message = body.message?.trim();
        let steps = run.steps;
        let clarificationResponse = run.clarificationResponse;
        const pending = steps.find((step) => step.status !== 'completed');
        if (run.status === 'awaiting_clarification' && !pending && run.result?.clarification) {
          const candidates = run.result.clarification.candidatePageIds;
          if (!pageId && !message) throw invalid('请选择页面或提供补充说明');
          if (pageId && candidates?.length && !candidates.includes(pageId))
            throw invalid('页面不在候选范围内');
          clarificationResponse = { submissionId, pageId, message };
        } else if (pending) {
          if (!tools || !tools.canRetry(pending)) throw conflict('页面草稿提交结果尚未确认');
          let next: ProjectAgentRun['steps'][number] = { ...pending, status: 'pending' };
          if (run.status === 'awaiting_clarification' && pending.clarification) {
            if (
              newPage &&
              !pageId &&
              pending.action?.kind === 'create_page' &&
              newPage.name.trim()
            ) {
              next = {
                ...next,
                action: { ...pending.action, page: newPage },
                clarification: undefined,
                message: undefined,
              };
            } else {
              if (!pageId || newPage || !pending.clarification.candidatePageIds?.includes(pageId))
                throw invalid('请选择已有页面或填写新页面信息');
              next = {
                ...pending,
                status: 'completed',
                receipt: { pageId },
                clarification: undefined,
                message: '使用已有页面',
              };
            }
          } else if (
            run.status === 'awaiting_clarification' &&
            pending.receipt?.pageClarification
          ) {
            const { pageClarification, pageRunId } = pending.receipt;
            if (
              !pageRunId ||
              (optionId &&
                !pageClarification.candidates?.some((item) => item.elementId === optionId)) ||
              (!optionId && !message)
            )
              throw invalid('请选择候选元素或提供补充说明');
            next = {
              ...next,
              attempt: (pending.attempt ?? 0) + 1,
              response: { submissionId, runId: pageRunId, optionId, message },
            };
          } else if (pending.errorCode === 'DELETE_CONFIRMATION_RECHECK') {
            next = { ...next, confirmation: undefined, errorCode: undefined };
          } else if (pending.retryFresh) {
            next = { ...next, retryFresh: undefined, attempt: (pending.attempt ?? 0) + 1 };
          }
          steps = steps.map((step) => (step.stepId === pending.stepId ? next : step));
        }
        if (newPage && !(run.status === 'awaiting_clarification' && pending?.clarification))
          throw invalid('当前步骤不接受新页面信息');
        if (
          pageId &&
          (!tools ||
            !(await tools.getSettings(projectId)).pages.some((page) => page.pageId === pageId))
        )
          throw invalid('页面不存在或不属于项目');
        const next: ProjectAgentRun = {
          ...run,
          status: 'running',
          error: undefined,
          steps,
          resumeRequests: [...(run.resumeRequests ?? []), { id: submissionId, hash }],
          result: steps.length ? run.result : undefined,
          clarificationResponse,
          updatedAt: nextUpdatedAt(run),
        };
        const history = context(
          (await repository.list(projectId, run.conversationId)).filter(
            (item) => item.runId !== runId,
          ),
        );
        task.controller.signal.throwIfAborted();
        await checkpoint(next, run);
        void execute(next, history, task).finally(complete);
        return next;
      } catch (error) {
        release();
        throw error;
      }
    },
    decide: async ({ projectId, runId, operationId, decision }: ProjectAgentDecision) => {
      await authorize(projectId);
      const retained = await repository.get(projectId, runId);
      if (
        retained?.steps.some(
          (step) =>
            step.confirmation?.operationId === operationId &&
            step.confirmation.decision === decision,
        )
      )
        return retained;
      const { task, complete, release } = reserve(projectId, runId);
      try {
        const run = await repository.get(projectId, runId);
        if (!run) throw notFound('项目运行记录不存在');
        const step = run.steps.find((item) => item.confirmation?.operationId === operationId);
        const confirmation = step?.confirmation;
        if (!step || !confirmation) throw notFound('删除确认不存在或已失效');
        if (confirmation.decision === decision) {
          release();
          return run;
        }
        if (
          confirmation.decision ||
          run.status !== 'awaiting_confirmation' ||
          step.status !== 'awaiting_confirmation'
        )
          throw conflict('删除确认已处理');
        const expired = decision === 'approve' && Date.parse(confirmation.expiresAt) <= Date.now();
        const next: ProjectAgentRun = {
          ...run,
          status: expired ? 'failed' : decision === 'approve' ? 'running' : 'cancelled',
          steps: run.steps.map((item) =>
            item !== step
              ? item
              : {
                  ...step,
                  status: expired || decision === 'reject' ? 'failed' : 'pending',
                  confirmation: expired ? undefined : { ...confirmation, decision },
                  message: expired
                    ? '删除确认已过期，请继续以重新核对目标'
                    : decision === 'reject'
                      ? '已拒绝删除'
                      : undefined,
                },
          ),
          updatedAt: nextUpdatedAt(run),
        };
        task.controller.signal.throwIfAborted();
        await checkpoint(next, run);
        if (next.status === 'running') void execute(next, [], task).finally(complete);
        else release();
        return next;
      } catch (error) {
        release();
        throw error;
      }
    },
    getConversation: async (projectId: string, conversationId: string) => {
      await authorize(projectId);
      const runs = await repository.list(projectId, conversationId);
      if (!runs.length) throw notFound('项目对话不存在');
      return tools ? Promise.all(runs.map(tools.projectReceipts)) : runs;
    },
    listConversations: async (projectId: string) => {
      await authorize(projectId);
      const runs = await repository.listConversationRuns(projectId);
      const conversations = new Map<string, { id: string; title: string; updatedAt: string }>();
      for (const run of runs) {
        const existing = conversations.get(run.conversationId);
        conversations.set(run.conversationId, {
          id: run.conversationId,
          title: existing?.title ?? run.message,
          updatedAt:
            existing && existing.updatedAt > run.updatedAt ? existing.updatedAt : run.updatedAt,
        });
      }
      return [...conversations.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    cancel: async (projectId: string, runId: string) => {
      const run = await getRun(projectId, runId);
      const task = active.get(projectId);
      if (task?.runId === runId) task.controller.abort();
      return run;
    },
    recover: () => repository.recover(new Date().toISOString()),
    shutdown: async () => {
      closing = true;
      for (const task of active.values()) task.controller.abort();
      await Promise.all([...active.values()].map(({ done }) => done));
    },
    deleteProject: async (projectId: string, remove: () => Promise<void>) => {
      if (active.has(projectId) || deleting.has(projectId)) throw conflict('请先停止项目助手');
      deleting.add(projectId);
      try {
        await remove();
      } finally {
        deleting.delete(projectId);
      }
    },
  };
};
