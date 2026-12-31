import { summarizeApi } from '../../../api-center/execution';
import type { ReadInstalledApi } from '../../tools/project-api';
import { createPlanningTools, projectApplicationSummary } from './planning-tools';
import { projectPlanningBudget, RunBudgetController } from '../../model/run-budget';
import {
  type ProjectAgentRun,
  type ProjectAgentPlan,
  isProjectAgentResult,
  type ProjectAgentResult,
  type ProjectSettings,
  type RunBudget,
} from '@origamix/shared';
import { ApiError, invalid } from '../../../errors';
import { AgentEngineError, type AgentEngine } from '../../model/agent-engine';
import { redactAgentMessage } from '../../events/safe-error';

const systemPrompt = [
  'apiServices 是应用已安装服务摘要。需要业务接口时委派页面助手检索契约，说明分页、详情、写入和刷新需求。不得执行真实业务请求。缺失接口请提示用户在 API 中心审阅导入差异并确认。',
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
    getProjectApi?: ReadInstalledApi;
    getSettings: (projectId: string) => Promise<ProjectSettings>;
    getModel: () => Promise<{
      engine: AgentEngine;
      modelRef: string;
      source?: 'configured' | 'environment';
    }>;
    budget: RunBudget;
  }) =>
  async (
    request: {
      projectId: string;
      message: string;
      reviewPlan?: boolean;
      selectedPageId?: string;
      onUsage?: (usage: NonNullable<ProjectAgentRun['usage']>[number]) => void;
      history: { role: 'user' | 'assistant'; text: string }[];
    },
    signal: AbortSignal,
  ): Promise<ProjectAgentResult & { plan?: ProjectAgentPlan }> => {
    if (!request.message.trim()) throw invalid('请输入项目问题');
    const settings = await input.getSettings(request.projectId);
    signal.throwIfAborted();
    const budget = new RunBudgetController(projectPlanningBudget(input.budget));
    const { engine, modelRef, source } = await input.getModel();
    let text: string;

    const planning = createPlanningTools(
      request.projectId,
      settings,
      (projectId) => input.getSettings(projectId),
      signal,
      budget,
    );
    try {
      const answer = await engine.run({
        modelId: modelRef,
        systemPrompt: request.reviewPlan
          ? systemPrompt +
            '\n如果用户请求创建应用，先用 submit_project_plan 提交可预览的核心页面计划，最多 8 步，每页配对 create_page 与 run_page_agent，写明验收条件。等待用户确认，不能声称已执行。'
          : systemPrompt,
        prompt: JSON.stringify({
          projectName: settings.name,
          pages: settings.pages,
          apiServices: input.getProjectApi
            ? summarizeApi(await input.getProjectApi(request.projectId))
            : undefined,
          shell: settings.shell,
          layout: settings.layout,
          routing: settings.routing,
          application: projectApplicationSummary(settings.application),
          history: request.history,
          message: request.message,
          selectedPageId: request.selectedPageId,
        }),
        tools: planning.tools,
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
      const { inputTokens, outputTokens, modelCalls, durationMs } = budget.snapshot();
      request.onUsage?.({
        modelRef,
        source: source ?? 'injected',
        inputTokens,
        outputTokens,
        modelCalls,
        durationMs,
      });
    }
    signal.throwIfAborted();

    const { plan, proposal } = planning.readSubmission();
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
