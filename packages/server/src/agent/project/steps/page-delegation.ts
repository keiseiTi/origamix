import { pageRequestId } from './step-identity';
import type { AgentRunRecord } from '../../persistence/contracts';
import { setTimeout } from 'node:timers/promises';
import { Check } from '@sinclair/typebox/value';
import {
  isAgentCommitRetryBlocked,
  type ProjectAgentPlan,
  type ProjectAgentRun,
  type ProjectSettings,
} from '@origamix/shared';
import { ClarificationResultSchema } from '@origamix/shared';
import { conflict, notFound } from '../../../errors';
import type { AgentService } from '../../page/agent-service';
import { isTerminalRunStatus, type AgentRunStore } from '../../persistence/contracts';
import { getWorkingSchemaState } from '../../../schema/schema-service';
import type { SchemaPageRef } from '../../../schema/schema-contracts';

type Step = ProjectAgentRun['steps'][number];

type PageAction = Extract<ProjectAgentPlan[number], { kind: 'run_page_agent' }>;
type Dependencies = {
  getSettings: (projectId: string) => Promise<ProjectSettings>;
  resolvePage: (projectId: string, pageId: string) => SchemaPageRef;
  pageAgent: Pick<AgentService, 'start' | 'cancel'>;
  pageRuns: Pick<AgentRunStore, 'findByClientRequest' | 'get'>;
};
const resolvePageResult = (step: Step, child: AgentRunRecord): Step => {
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
        child.errorMessage ?? (child.status === 'cancelled' ? '页面任务已取消' : '页面任务未完成'),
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
};
export const createPageDelegation = ({
  getSettings,
  resolvePage,
  pageAgent,
  pageRuns,
}: Dependencies) => {
  const findOrStartPageRun = async (
    run: ProjectAgentRun,
    step: Step,
    action: PageAction,
    pageId: string,
    clientRequestId: string,
    signal: AbortSignal,
  ) => {
    const { projectId } = run;
    const page = resolvePage(projectId, pageId);
    const child = await pageRuns.findByClientRequest(projectId, pageId, clientRequestId);

    if (child) return child;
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
        prior.clientRequestId !== pageRequestId(run, step, (step.attempt ?? 0) - 1) ||
        !isTerminalRunStatus(prior.status) ||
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
    if (
      Check(ClarificationResultSchema, clarification) &&
      clarification.componentRequest &&
      working.workingVersion !== clarification.baseWorkingVersion
    )
      throw conflict('组件申请后页面已变化，请重新确认页面需求');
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
              ...(step.response?.message ? [action.instruction] : []),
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

    return started.run;
  };
  return async (
    run: ProjectAgentRun,
    step: Step,
    action: PageAction,
    checkpoint: (step: Step) => Promise<void>,
    signal: AbortSignal,
    onUsage?: (usage: NonNullable<ProjectAgentRun['usage']>[number]) => void,
  ): Promise<Step> => {
    const { projectId } = run;
    const target = action.target;
    const pageId =
      'pageId' in target
        ? target.pageId
        : run.steps.find(({ stepId }) => stepId === target.createdBy)?.receipt?.pageId;
    if (!pageId || !(await getSettings(projectId)).pages.some((page) => page.pageId === pageId))
      throw notFound('目标页面不存在或不属于项目');

    const clientRequestId = pageRequestId(run, step);

    let child = await findOrStartPageRun(run, step, action, pageId, clientRequestId, signal);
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
      while (!isTerminalRunStatus(child.status)) {
        await setTimeout(350, undefined, { signal });
        const retained = await pageRuns.get(childId);
        if (!retained) throw notFound('页面运行记录不存在');
        child = retained;
      }
      onUsage?.({
        pageRunId: child.id,
        stepId: step.stepId,
        source: 'page',
        modelRef: child.modelRef,
        inputTokens: child.inputTokens,
        outputTokens: child.outputTokens,
        modelCalls: child.modelCalls,
        durationMs: child.durationMs ?? 0,
      });
      return resolvePageResult(step, child);
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  };
};
