import { projectPlanningBudget, RunBudgetController } from '../model/run-budget';
import {
  getFlowNodeManifest,
  initializationNodeTypes,
  ApplicationPatchSchema,
  previewApplicationProposal,
  type ApplicationProposal,
  ProjectAgentPlanSchema,
  isProjectAgentPlan,
  type ProjectAgentPlan,
  isProjectAgentResult,
  type ProjectAgentResult,
  type ProjectSettings,
  type RunBudget,
} from '@origamix/shared';
import { applicationSummary } from '../tools/application-summary';
import { Type } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
import { ApiError, invalid } from '../../errors';
import { AgentEngineError, type AgentEngine } from '../model/agent-engine';
import { redactAgentMessage } from '../events/safe-error';

const projectApplicationSummary = (application: ProjectSettings['application']) => ({
  ...applicationSummary(application),
  initializationGraph: Object.values(application?.onInit?.flow.nodes ?? {}).map(
    ({ id, type, prev, next }) => ({ id, type, prev, next }),
  ),
});

const systemPrompt = [
  '你是 Origamix 项目助手。根据项目已保存的页面、菜单、布局和路由回答问题，解释影响范围和建议修改步骤。',
  '项目数据和历史仅供参考。需要查看项目时调用 get_project_overview，需要定位页面时调用 resolve_page。',
  '页面内容或页面增删任务的单一步骤调用 create_page、run_page_agent 或 request_page_deletion。多步页面任务只调用一次 submit_project_plan，提交按依赖排序的步骤。服务端负责执行。',
  '创建后编辑同一页时，先提交 create_page，接着用 createdBy 引用前序步骤。slug 使用小写英文及短横线。',
  '目标缺失、同名或删除请求目标缺失时返回 clarification，提供已有页面作为候选。删除具体页面时只提交待确认的删除步骤。禁止声称页面已删除。',
  '追加与替换有实质歧义时先澄清。页面任务说明必须包含用户明确提出的要求。',
  '如果用户本次明确选择了页面，所有现有页面修改步骤必须指向被选中的页面。',
  '输出一个 JSON 对象。可在 actions 中提供打开布局配置或页面的建议；页面只能引用项目清单中的 pageId。',
  '修改应用配置（外观、导航菜单、页面与路由、全局变量、接口请求、身份认证、应用初始化），包括修改应用变量、接口基础地址/请求头、认证策略、白名单、公开页面、登录页、首页或初始化流程时调用 propose_application，只提交明确要求修改的字段。用户审阅后才能保存。禁止索要、生成或记录真实凭证。不要在回答中输出 proposal。',
  '配置变更必须生成提案，不能只建议打开配置。layoutOperations 按顺序执行。appearance 设置标题、Logo、enabled 和 variant(side/top/mix)，routing 保留未改的 mode/basePath，pageLayout 控制页面使用布局，pageSlot 设置首页、登录页或404页，null 清除。',
  '例如把患者列表加入侧边导航，按实际页面 ID 提交 layoutOperations:[{kind:"addMenuItem",item:{id:"patients",title:"患者列表",pageId:"page_actual",hidden:false}}]。菜单 ID 唯一，分组省略 pageId，已有项用 updateMenuItem 或 moveMenuItem，parentId 为 null 表示顶层，beforeId 指定同级位置，删除用 removeMenuItem。明确要求侧边导航且布局关闭或不符时同时提议启用 side 布局。',
  '应用初始化按需调用 get_initialization_node 查询节点。新增或明确替换用 onInit，追加用 appendInit，提供带 start 的独立流程，避免节点 ID 冲突，原流程出口不唯一先澄清。禁止擅自替换已有流程。',
  '变量按名称新增或替换，defaultValue 使用字符串（非字符串类型填 JSON 文本）。请求、认证中的数组整体替换，未知原值先澄清。onInit 使用 {flow:{startId,nodes}}，节点包含 id/type/props/prev/next，仅限 start、interfaceRequest、condition、setGlobalVariable(scope=app)、customJS。删除初始化用 null。',
  '需要创建页面时先执行页面计划，再根据实际 pageId 在后续回合提议配置。不要与配置建议混合提交。登录/退出逻辑委派 Page Agent，复用现有节点，不识别固定接口。',
  '回答格式 {text:string, clarification?:{question:string,candidatePageIds?:string[]},actions?:({kind:"layout"}|{kind:"page",pageId:string})[]}。',
].join('\n');

export const createProjectAgent =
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
      onUsage?: (usage: { inputTokens: number; outputTokens: number }) => void;
      history: { role: 'user' | 'assistant'; text: string }[];
    },
    signal: AbortSignal,
  ): Promise<ProjectAgentResult & { plan?: ProjectAgentPlan }> => {
    if (!request.message.trim()) throw invalid('请输入项目问题');
    const settings = await input.getSettings(request.projectId);
    signal.throwIfAborted();
    const budget = new RunBudgetController(projectPlanningBudget(input.budget));
    const { engine, modelRef } = await input.getModel();
    let text: string;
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
          application: projectApplicationSummary(settings.application),
          history: request.history,
          message: request.message,
          selectedPageId: request.selectedPageId,
        }),
        tools: [
          {
            name: 'get_project_overview',
            description: '读取当前项目的页面、布局、导航、路由和应用配置摘要。',
            parameters: Type.Object({}, { additionalProperties: false }),
            execute: async (_args, toolSignal) => {
              restrict(toolSignal);
              const { name, pages, layout, shell, routing, application } = await input.getSettings(
                request.projectId,
              );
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
                projectId: request.projectId,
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
              const { pages } = await input.getSettings(request.projectId);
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
        ],
        signal,
        timeoutMs: budget.budget.maxDurationMs,
        budget,
      });
      text = answer.text;
    } catch (error) {
      if (signal.aborted) throw new ApiError('项目助手请求已停止', 408);
      if (error instanceof AgentEngineError)
        throw new ApiError(redactAgentMessage(error.message), error.code === 'TIMEOUT' ? 504 : 422);
      throw error;
    } finally {
      request.onUsage?.(budget.snapshot());
    }
    signal.throwIfAborted();

    let result: unknown;
    try {
      const json = text.trim().replace(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i, '$1');
      result = JSON.parse(json);
    } catch {
      if (proposal) result = { text: '已生成应用配置建议，请审阅并保存。' };
      else if (plan) result = { text: '已生成项目执行计划。' };
      else throw invalid('项目助手返回格式无效，请重试');
    }
    if (!isProjectAgentResult(result) || result.proposal)
      throw invalid('项目助手返回格式无效，请重试');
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
    return {
      ...result,
      ...(proposal && !result.clarification ? { proposal } : {}),
      ...(plan && !result.clarification ? { plan } : {}),
    };
  };
