import { createProjectReceipts } from './project-receipts';
import { projectStepKey, pageRequestId } from './step-identity';
import { createPageDelegation } from './page-delegation';
import { nanoid } from 'nanoid';
import type { Static } from '@sinclair/typebox';
import {
  type ProjectAgentPlan,
  type ProjectAgentRun,
  type ProjectSettings,
  CreatePageSchema,
} from '@origamix/shared';
import { ApiError, conflict, invalid, notFound } from '../../../errors';
import type { AgentService } from '../../page/agent-service';
import type { AgentRunStore } from '../../persistence/contracts';
import type { SchemaPageRef } from '../../../schema/schema-contracts';

type Step = ProjectAgentRun['steps'][number];
type Action = ProjectAgentPlan[number];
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
  const receipts = createProjectReceipts(resolvePage, pageRuns);

  const executePageAgent = createPageDelegation({ getSettings, resolvePage, pageAgent, pageRuns });
  const executeCreatePage = async (
    run: ProjectAgentRun,
    step: Step,
    action: Extract<Action, { kind: 'create_page' }>,
    signal: AbortSignal,
  ): Promise<Step> => {
    const { projectId } = run;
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
  };

  const executeDeletePage = async (
    run: ProjectAgentRun,
    step: Step,
    action: Extract<Action, { kind: 'delete_page' }>,
    signal: AbortSignal,
  ): Promise<Step> => {
    const { projectId } = run;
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
    const observed = await receipts.projectReceipts(run);
    if (
      observed.steps.some((item) => item.receipt?.workingHash && item.receipt.saveState !== 'saved')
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
  };
  const execute = async (
    run: ProjectAgentRun,
    step: Step,
    checkpoint: (step: Step) => Promise<void>,
    signal: AbortSignal,
    onUsage?: (usage: NonNullable<ProjectAgentRun['usage']>[number]) => void,
  ): Promise<Step> => {
    signal.throwIfAborted();
    const action = step.action;
    if (!action) throw invalid('项目步骤缺少执行参数');

    switch (action.kind) {
      case 'create_page':
        return executeCreatePage(run, step, action, signal);
      case 'delete_page':
        return executeDeletePage(run, step, action, signal);
      case 'run_page_agent':
        return executePageAgent(run, step, action, checkpoint, signal, onUsage);
    }
  };

  return {
    prepare: async (projectId: string, plan: ProjectAgentPlan, selectedPageId?: string) =>
      prepareProjectPlan(plan, await getSettings(projectId), selectedPageId),
    execute,
    ...receipts,
    checkSkip: async (run: ProjectAgentRun, step: Step) => {
      const action = step.action;
      if (action?.kind === 'create_page') {
        const id = 'page_' + projectStepKey(run, step);
        if ((await getSettings(run.projectId)).pages.some((p) => p.pageId === id))
          throw conflict('页面已创建，请先继续核对结果');
        return;
      }
      if (action?.kind !== 'run_page_agent') throw conflict('该步骤无法跳过');
      const target = action.target;
      const pageId =
        'pageId' in target
          ? target.pageId
          : run.steps.find((s) => s.stepId === target.createdBy)?.receipt?.pageId;
      if (!pageId) throw conflict('无法核对页面任务');
      const child = await pageRuns.findByClientRequest(
        run.projectId,
        pageId,
        pageRequestId(run, step),
      );
      if (child || step.receipt?.pageRunId) {
        if (
          !child ||
          child.id !== step.receipt?.pageRunId ||
          !(await receipts.needsNewAttempt(run, step))
        )
          throw conflict('页面任务结果尚未确认，请先继续核对');
      }
    },
    getSettings,
  };
};
