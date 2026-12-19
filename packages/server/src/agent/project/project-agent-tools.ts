import { createHash } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { nanoid } from 'nanoid';
import { Check } from '@sinclair/typebox/value';
import type { Static } from '@sinclair/typebox';
import {
  isAgentCommitRetryBlocked,
  type ProjectAgentPlan,
  type ProjectAgentRun,
  type ProjectSettings,
  CreatePageSchema,
} from '@origamix/shared';
import { ClarificationResultSchema } from '@origamix/shared';
import { ApiError, conflict, invalid, notFound } from '../../errors';
import type { AgentService } from '../page/agent-service';
import { terminalStatuses, type AgentRunStore } from '../persistence/contracts';
import { getRevisionSaveStates, getWorkingSchemaState } from '../../schema/schema-service';
import type { SchemaPageRef } from '../../schema/schema-contracts';

type Step = ProjectAgentRun['steps'][number];
type Action = ProjectAgentPlan[number];
export const projectStepKey = (run: ProjectAgentRun, step: Step) =>
  createHash('sha256')
    .update(JSON.stringify([run.projectId, run.runId, step.stepId]))
    .digest('hex')
    .slice(0, 32);

export const prepareProjectPlan = (
  plan: ProjectAgentPlan,
  settings: ProjectSettings,
  selectedPageId?: string,
): Step[] => {
  const earlier = new Map<string, Action>();
  return plan.map((action) => {
    const { stepId, kind } = action;
    if (earlier.has(stepId)) throw invalid('项目步骤标识重复');
    const target = action.kind === 'create_page' ? undefined : action.target;
    if (
      target &&
      'pageId' in target &&
      (!settings.pages.some((page) => page.pageId === target.pageId) ||
        (selectedPageId && selectedPageId !== target.pageId))
    )
      throw invalid('页面任务目标与当前项目或用户选择不一致');
    const createdBy = target && 'createdBy' in target ? target.createdBy : undefined;
    if (createdBy && earlier.get(createdBy)?.kind !== 'create_page')
      throw invalid('页面任务只能引用此前的创建步骤');
    earlier.set(stepId, action);
    return { stepId, kind, status: 'pending', action, dependsOn: createdBy ? [createdBy] : [] };
  });
};

export const createProjectAgentTools = ({
  getSettings,
  createPage,
  checkPageDeletion,
  deletePage,
  resolvePage,
  pageAgent,
  pageRuns,
}: {
  getSettings: (projectId: string) => Promise<ProjectSettings>;
  createPage: (
    projectId: string,
    input: Static<typeof CreatePageSchema>,
    stepPageId: string,
  ) => Promise<{ id: string }>;
  checkPageDeletion?: (projectId: string, pageId: string) => Promise<void>;
  deletePage?: (projectId: string, pageId: string, expectedHash: string) => Promise<void>;
  resolvePage: (projectId: string, pageId: string) => SchemaPageRef;
  pageAgent: Pick<AgentService, 'start' | 'cancel'>;
  pageRuns: Pick<AgentRunStore, 'findByClientRequest' | 'get'>;
}) => {
  const execute = async (
    run: ProjectAgentRun,
    step: Step,
    checkpoint: (step: Step) => Promise<void>,
    signal: AbortSignal,
    onUsage?: (usage: { inputTokens: number; outputTokens: number }) => void,
  ): Promise<Step> => {
    signal.throwIfAborted();
    const { projectId } = run;
    const action = step.action;
    if (!action) throw invalid('项目步骤缺少执行参数');

    if (action.kind === 'create_page') {
      const expectedId = `page_${projectStepKey(run, step)}`;
      const { pages } = await getSettings(projectId);
      const collisions = pages.filter(
        (page) => page.name === action.page.name.trim() || page.slug === action.page.slug,
      );
      if (!pages.some((page) => page.pageId === expectedId) && collisions.length) {
        return {
          ...step,
          status: 'awaiting_clarification',
          clarification: {
            question: '已有同名页面或相同路由。请选择现有页面，或填写新名称与路由。',
            candidatePageIds: collisions.map((page) => page.pageId).slice(0, 20),
          },
        };
      }
      signal.throwIfAborted();
      try {
        const page = await createPage(projectId, action.page, expectedId);
        return {
          ...step,
          status: 'completed',
          receipt: { pageId: page.id },
          message: '页面已创建',
        };
      } catch (error) {
        // A concurrent edit can introduce the collision after the first read.
        if (error instanceof ApiError && error.statusCode === 409) {
          const latest = (await getSettings(projectId)).pages;
          const retained = latest.find(({ pageId }) => pageId === expectedId);
          if (retained)
            return {
              ...step,
              status: 'completed',
              receipt: { pageId: retained.pageId },
              message: '页面已创建',
            };
          const candidates = latest.filter(
            (page) => page.name === action.page.name.trim() || page.slug === action.page.slug,
          );
          if (candidates.length)
            return {
              ...step,
              status: 'awaiting_clarification',
              clarification: {
                question: '页面名称或路由已被使用。请选择现有页面，或填写新名称与路由。',
                candidatePageIds: candidates.map(({ pageId }) => pageId).slice(0, 20),
              },
            };
        }
        throw error;
      }
    }

    if (action.kind === 'delete_page') {
      const pageId = action.target.pageId;
      const confirmation = step.confirmation;
      if (confirmation?.decision === 'approve') {
        if (!deletePage) throw invalid('页面删除工具不可用');
        signal.throwIfAborted();
        await deletePage(projectId, pageId, confirmation.manifestHash);
        return { ...step, status: 'completed', receipt: { pageId }, message: '页面已删除' };
      }
      const settings = await getSettings(projectId);
      const page = settings.pages.find((item) => item.pageId === pageId);
      if (!page) throw notFound('待删除页面不存在');
      if (!checkPageDeletion) throw invalid('页面删除检查不可用');
      await checkPageDeletion(projectId, pageId);
      const observed = await projectReceipts(run);
      if (
        observed.steps.some(
          (item) => item.receipt?.workingHash && item.receipt.saveState !== 'saved',
        )
      )
        throw conflict('请先预览并保存本次任务生成的页面草稿，再继续删除');
      return {
        ...step,
        status: 'awaiting_confirmation',
        message: undefined,
        confirmation: {
          kind: 'delete_page',
          operationId: nanoid(),
          pageId,
          projectName: settings.name,
          name: page.name,
          slug: page.slug,
          manifestHash: settings.manifestHash,
          expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
        },
      };
    }

    const target = action.target;
    const pageId =
      'pageId' in target
        ? target.pageId
        : run.steps.find(({ stepId }) => stepId === target.createdBy)?.receipt?.pageId;
    if (!pageId || !(await getSettings(projectId)).pages.some((page) => page.pageId === pageId))
      throw notFound('目标页面不存在或不属于项目');

    const page = resolvePage(projectId, pageId);
    const clientRequestId = `project_${projectStepKey(run, step)}_${step.attempt ?? 0}`;
    let child = await pageRuns.findByClientRequest(projectId, pageId, clientRequestId);
    if (!child) {
      const working = await getWorkingSchemaState(page);
      // A retry is a new admission in the original thread. Recovery above reuses
      // an already admitted attempt and must never submit it twice.
      const priorId = step.receipt?.pageRunId;
      const prior = priorId ? await pageRuns.get(priorId) : undefined;
      if (
        priorId &&
        (!prior ||
          prior.projectId !== projectId ||
          prior.pageId !== pageId ||
          prior.conversationId !== step.receipt?.pageConversationId ||
          prior.clientRequestId !==
            `project_${projectStepKey(run, step)}_${(step.attempt ?? 0) - 1}` ||
          !terminalStatuses.includes(prior.status) ||
          isAgentCommitRetryBlocked(prior.errorCode) ||
          prior.resultWorkingVersion)
      )
        throw conflict('上次页面任务状态已变化，请核对草稿');
      const source = step.response ? await pageRuns.get(step.response.runId) : undefined;
      const clarification = source?.outcomeJson;
      if (
        step.response &&
        (!source ||
          source.projectId !== projectId ||
          source.pageId !== pageId ||
          !Check(ClarificationResultSchema, clarification))
      )
        throw conflict('页面澄清已不可用，请在页面对话中继续');
      const baseWorkingVersion = working.workingVersion;
      signal.throwIfAborted();
      const started = await pageAgent.start({
        version: '1',
        projectId,
        pageId,
        clientRequestId,
        baseWorkingVersion,
        content: {
          version: '1',
          blocks: [
            {
              type: 'text',
              text: [
                step.response?.message ?? action.instruction,
                ...action.acceptance.map((item) => `验收条件：${item}`),
              ]
                .join('\n')
                .slice(0, 8000),
            },
          ],
        },
        ...(prior
          ? {
              conversationId: prior.conversationId,
              ...(prior.id !== step.response?.runId ? { retryOfRunId: prior.id } : {}),
            }
          : {}),
        ...(source && step.response && Check(ClarificationResultSchema, clarification)
          ? {
              conversationId: source.conversationId,
              ...(step.response.optionId
                ? {
                    clarification: {
                      runId: source.id,
                      clarificationId: clarification.clarificationId,
                      selectedElementId: step.response.optionId,
                    },
                  }
                : {}),
            }
          : {}),
      });
      child = started.run;
    }
    const childId = child.id;
    const cancel = () => {
      void pageAgent.cancel(childId, clientRequestId).catch(() => undefined);
    };
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
    try {
      step = {
        ...step,
        message: undefined,
        errorCode: undefined,
        receipt: { pageId, pageRunId: childId, pageConversationId: child.conversationId },
      };
      await checkpoint(step);
      while (!terminalStatuses.includes(child.status)) {
        await setTimeout(350, undefined, { signal });
        const retained = await pageRuns.get(childId);
        if (!retained) throw notFound('页面运行记录不存在');
        child = retained;
      }
      onUsage?.(child);
      const outcome = child.outcomeJson;
      if (child.outcome === 'needs_clarification' && Check(ClarificationResultSchema, outcome))
        return {
          ...step,
          status: 'awaiting_clarification',
          receipt: { ...step.receipt!, pageClarification: outcome },
        };
      const message =
        outcome &&
        typeof outcome === 'object' &&
        'response' in outcome &&
        typeof outcome.response === 'string'
          ? outcome.response
          : undefined;
      if (child.status !== 'completed')
        return {
          ...step,
          status: 'failed',
          errorCode: child.errorCode,
          message:
            child.errorMessage ??
            (child.status === 'cancelled' ? '页面任务已取消' : '页面任务未完成'),
        };
      if (child.outcome === 'refused')
        return {
          ...step,
          status: 'failed',
          message: message ?? '页面助手未执行修改',
        };
      return {
        ...step,
        status: 'completed',
        message: message ?? (child.resultWorkingHash ? '草稿已生成' : '页面助手已答复'),
        receipt: {
          ...step.receipt!,
          operationCount: child.operationCount,
          workingHash: child.resultWorkingHash,
          workingVersion: child.resultWorkingVersion,
        },
      };
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  };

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
    prepare: async (projectId: string, plan: ProjectAgentPlan, selectedPageId?: string) =>
      prepareProjectPlan(plan, await getSettings(projectId), selectedPageId),
    execute,
    projectReceipts,
    projectRunReceipts,
    getSettings,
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
        terminalStatuses.includes(child.status) &&
        !child.resultWorkingVersion &&
        (child.status !== 'completed' || child.outcome === 'refused')
      );
    },
    canRetry: (step: Step) => !isAgentCommitRetryBlocked(step.errorCode),
  };
};
