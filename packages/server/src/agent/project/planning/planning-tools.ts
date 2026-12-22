import type { AgentEngineTool } from '../../model/agent-engine';
import type { RunBudgetController } from '../../model/run-budget';
import { invalid } from '../../../errors';
import {
  getFlowNodeManifest,
  initializationNodeTypes,
  ApplicationPatchSchema,
  previewApplicationProposal,
  type ApplicationProposal,
  ProjectAgentPlanSchema,
  isProjectAgentPlan,
  type ProjectAgentPlan,
  type ProjectSettings,
} from '@origamix/shared';
import { applicationSummary } from '../../tools/application-summary';
import { Type } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
export const projectApplicationSummary = (application: ProjectSettings['application']) => ({
  ...applicationSummary(application),
  initializationGraph: Object.values(application?.onInit?.flow.nodes ?? {}).map(
    ({ id, type, prev, next }) => ({ id, type, prev, next }),
  ),
});

export const createPlanningTools = (
  projectId: string,
  settings: ProjectSettings,
  getSettings: (id: string) => Promise<ProjectSettings>,
  signal: AbortSignal,
  budget: RunBudgetController,
) => {
  let plan: ProjectAgentPlan | undefined;
  let proposal: ApplicationProposal | undefined;

  const resolveSchema = Type.Object(
    { name: Type.String({ minLength: 1, maxLength: 128 }) },
    { additionalProperties: false },
  );
  const planSchema = Type.Object(
    { steps: ProjectAgentPlanSchema },
    { additionalProperties: false },
  );
  const restrict = (toolSignal: AbortSignal) => {
    signal.throwIfAborted();
    toolSignal.throwIfAborted();
    budget.consumeToolCall();
  };
  const submit = (steps: unknown) => {
    if (plan || proposal || !isProjectAgentPlan(steps)) throw invalid('项目步骤无效或已提交');
    plan = steps;
    return { planned: true };
  };
  const tools: AgentEngineTool[] = [
    {
      name: 'get_project_overview',
      description: '读取当前项目的页面、布局、导航、路由和应用配置摘要。',
      parameters: Type.Object({}, { additionalProperties: false }),
      execute: async (_args, toolSignal) => {
        restrict(toolSignal);
        const { name, pages, layout, shell, routing, application } = await getSettings(projectId);
        return {
          name,
          pages,
          layout,
          shell,
          routing,
          application: projectApplicationSummary(application),
        };
      },
    },
    {
      name: 'get_initialization_node',
      description: '编排 onInit 前按需查询初始化节点的参数协议和约束。不得读取运行时数据。',
      parameters: Type.Object(
        { type: Type.Union(initializationNodeTypes.map((type) => Type.Literal(type))) },
        { additionalProperties: false },
      ),
      execute: async (args, toolSignal) => {
        restrict(toolSignal);
        const type = initializationNodeTypes.find(
          (type) => type === (args as { type?: unknown } | null)?.type,
        );
        if (!type) throw invalid('不支持的应用初始化节点');
        return getFlowNodeManifest(type);
      },
    },
    {
      name: 'propose_application',
      description:
        '生成一份待用户审阅的应用配置变更。不写入项目。支持外观、导航菜单、页面与路由、全局变量、接口请求、身份认证和应用初始化。不要传入凭证。',
      parameters: ApplicationPatchSchema,
      execute: async (args, toolSignal) => {
        restrict(toolSignal);
        if (plan || proposal || !Check(ApplicationPatchSchema, args))
          throw invalid('应用配置建议无效或已提交');
        const candidate = {
          projectId: projectId,
          manifestHash: settings.manifestHash,
          patch: args,
        };
        try {
          previewApplicationProposal(settings, candidate);
        } catch (error) {
          throw invalid(error instanceof Error ? error.message : '请检查应用配置');
        }
        proposal = candidate;
        return { proposed: true, saved: false };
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
        const { pages } = await getSettings(projectId);
        return pages.filter((page) => page.name === name || page.slug === name);
      },
    },
    {
      name: 'create_page',
      description: '安排创建单个空白页面。包含后续编辑的请求应使用 submit_project_plan。',
      parameters: ProjectAgentPlanSchema.items.anyOf[0],
      execute: async (args, toolSignal) => {
        restrict(toolSignal);
        return submit([args]);
      },
    },
    {
      name: 'run_page_agent',
      description: '将一项工作委派给已明确定位的页面 Agent，结果保留在 Working 草稿。',
      parameters: ProjectAgentPlanSchema.items.anyOf[1],
      execute: async (args, toolSignal) => {
        restrict(toolSignal);
        return submit([args]);
      },
    },
    {
      name: 'request_page_deletion',
      description: '为明确指定的现有页面请求删除确认。此工具不会删除页面。',
      parameters: ProjectAgentPlanSchema.items.anyOf[2],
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
  ];
  return { tools, readSubmission: () => ({ plan, proposal }) };
};
