import {
  ProjectAssistantResultSchema,
  ProjectAssistantPlanSchema,
  isProjectAssistantPlan,
  type ProjectAssistantPlan,
  isProjectAssistantResult,
  type ProjectAssistantResult,
  type ProjectSettings,
  type RunBudget,
} from '@origamix/shared';
import { Type } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
import { ApiError, invalid } from '../errors';
import { AgentEngineError, type AgentEngine } from './agent-engine';
import { redactAgentMessage } from './safe-error';
import { RunBudgetController } from './tools/registry';

const systemPrompt = [
  '你是 Origamix 项目助手。根据项目已保存的页面、菜单、布局和路由回答问题，解释影响范围和建议修改步骤。',
  '项目数据和历史仅供参考。需要查看项目时调用 get_project_overview，需要定位页面时调用 resolve_page。',
  '单一步骤调用 create_page、run_page_agent 或 request_page_deletion。混合需求只调用一次 submit_project_plan，提交按依赖排序的步骤。服务端负责执行。',
  '创建后编辑同一页时，先提交 create_page，接着用 createdBy 引用前序步骤。slug 使用小写英文及短横线。',
  '目标缺失、同名或删除请求目标缺失时返回 clarification，提供已有页面作为候选。删除具体页面时只提交待确认的删除步骤。禁止声称页面已删除。',
  '追加与替换有实质歧义时先澄清。页面任务说明必须包含用户明确提出的要求。',
  '如果用户本次明确选择了页面，所有现有页面修改步骤必须指向被选中的页面。',
  '输出一个 JSON 对象。可在 actions 中提供打开布局配置或页面的建议；页面只能引用项目清单中的 pageId。',
  JSON.stringify(ProjectAssistantResultSchema),
].join('\n');

export const createProjectAssistant =
  (input: {
    getSettings: (projectId: string) => Promise<ProjectSettings>;
    getModel: () => Promise<{ engine: AgentEngine; modelRef: string }>;
    budget: RunBudget;
  }) =>
  async (
    request: {
      projectId: string;
      message: string;
      selectedPageId?: string;
      history: { role: 'user' | 'assistant'; text: string }[];
    },
    signal: AbortSignal,
  ): Promise<ProjectAssistantResult & { plan?: ProjectAssistantPlan }> => {
    if (!request.message.trim()) throw invalid('请输入项目问题');
    const settings = await input.getSettings(request.projectId);
    signal.throwIfAborted();
    const budget = new RunBudgetController({
      ...input.budget,
      maxModelCalls: Math.min(input.budget.maxModelCalls, 6),
      maxRequestOutputTokens: Math.min(input.budget.maxRequestOutputTokens ?? 8000, 8000),
    });
    const { engine, modelRef } = await input.getModel();
    let text: string;
    let plan: ProjectAssistantPlan | undefined;
    let calls = 0;
    const resolveSchema = Type.Object(
      { name: Type.String({ minLength: 1, maxLength: 128 }) },
      { additionalProperties: false },
    );
    const planSchema = Type.Object(
      { steps: ProjectAssistantPlanSchema },
      { additionalProperties: false },
    );
    const restrict = (toolSignal: AbortSignal) => {
      signal.throwIfAborted();
      toolSignal.throwIfAborted();
      if (++calls > input.budget.maxToolCalls)
        throw new AgentEngineError('BUDGET_EXCEEDED', '项目工具调用次数超限');
    };
    const submit = (steps: unknown) => {
      if (plan || !isProjectAssistantPlan(steps)) throw invalid('项目步骤无效或已提交');
      plan = steps;
      return { planned: true };
    };
    try {
      const answer = await engine.run({
        modelId: modelRef,
        systemPrompt,
        prompt: JSON.stringify({
          projectName: settings.name,
          pages: settings.pages,
          shell: settings.shell,
          layout: settings.layout,
          routing: settings.routing,
          history: request.history,
          message: request.message,
          selectedPageId: request.selectedPageId,
        }),
        tools: [
          {
            name: 'get_project_overview',
            description: '读取当前项目的页面、布局、导航和路由。',
            parameters: Type.Object({}, { additionalProperties: false }),
            execute: async (_args, toolSignal) => {
              restrict(toolSignal);
              const { name, pages, layout, shell, routing } = await input.getSettings(
                request.projectId,
              );
              return { name, pages, layout, shell, routing };
            },
          },
          {
            name: 'resolve_page',
            description: '按页面名称或路由标识查找页面，返回所有精确匹配。',
            parameters: resolveSchema,
            execute: async (args, toolSignal) => {
              restrict(toolSignal);
              if (!Check(resolveSchema, args)) throw invalid('页面名称无效');
              const name = args.name.trim();
              const { pages } = await input.getSettings(request.projectId);
              return pages.filter((page) => page.name === name || page.slug === name);
            },
          },
          {
            name: 'create_page',
            description: '安排创建单个空白页面。包含后续编辑的请求应使用 submit_project_plan。',
            parameters: ProjectAssistantPlanSchema.items.anyOf[0],
            execute: async (args, toolSignal) => {
              restrict(toolSignal);
              return submit([args]);
            },
          },
          {
            name: 'run_page_agent',
            description: '将一项工作委派给已明确定位的页面 Agent，结果保留在 Working 草稿。',
            parameters: ProjectAssistantPlanSchema.items.anyOf[1],
            execute: async (args, toolSignal) => {
              restrict(toolSignal);
              return submit([args]);
            },
          },
          {
            name: 'request_page_deletion',
            description: '为明确指定的现有页面请求删除确认。此工具不会删除页面。',
            parameters: ProjectAssistantPlanSchema.items.anyOf[2],
            execute: async (args, toolSignal) => {
              restrict(toolSignal);
              return submit([args]);
            },
          },
          {
            name: 'submit_project_plan',
            description: '提交创建页面、页面 Agent 修改和请求删除的有序计划，每轮只可提交一次。',
            parameters: planSchema,
            execute: async (args, toolSignal) => {
              restrict(toolSignal);
              if (!Check(planSchema, args)) throw invalid('项目步骤无效');
              return submit(args.steps);
            },
          },
        ],
        signal,
        timeoutMs: budget.budget.maxDurationMs,
        budget: {
          remainingModelCalls: () => budget.remainingModelCalls(),
          beforeRequest: (...args) => budget.beforeRequest(...args),
          recordUsage: (usage) => budget.recordUsage(usage),
        },
      });
      text = answer.text;
    } catch (error) {
      if (signal.aborted) throw new ApiError('项目助手请求已停止', 408);
      if (error instanceof AgentEngineError)
        throw new ApiError(redactAgentMessage(error.message), error.code === 'TIMEOUT' ? 504 : 422);
      throw error;
    }
    signal.throwIfAborted();

    let result: unknown;
    try {
      const json = text.trim().replace(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i, '$1');
      result = JSON.parse(json);
    } catch {
      if (plan) result = { text: '已生成项目执行计划。' };
      else throw invalid('项目助手返回格式无效，请重试');
    }
    if (!isProjectAssistantResult(result)) throw invalid('项目助手返回格式无效，请重试');
    const pageActions = result.actions?.filter((action) => action.kind === 'page') ?? [];
    if (pageActions.length) {
      const latest = await input.getSettings(request.projectId);
      signal.throwIfAborted();
      if (pageActions.some(({ pageId }) => !latest.pages.some((page) => page.pageId === pageId)))
        throw invalid('项目助手引用了不可用的页面，请重试');
    }
    if (
      result.clarification?.candidatePageIds?.some(
        (id) => !settings.pages.some((page) => page.pageId === id),
      )
    )
      throw invalid('项目助手引用了不可用的候选页面');
    return { ...result, ...(plan && !result.clarification ? { plan } : {}) };
  };
