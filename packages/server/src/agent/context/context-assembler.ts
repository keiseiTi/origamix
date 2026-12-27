import { compactPage } from '../tools/material-payload';
import { applicationSummary } from '../tools/application-summary';
import { SYSTEM_POLICY } from './system-policy';
import { AgentEngineError } from '../model/agent-engine';
import type { getManifestMaterials } from '../../projects/shared/project-materials';
import { flowNodeManifests, type OrigamixPageSchema } from '@origamix/shared';
import { FLOW_GENERATION_GUIDE } from './flow-guidance';
import { conflict } from '../../errors';
import type { StoredMessage } from '../../conversations/conversation-repository';
import type { ProductDocSnippet, ProductDocsProvider } from './product-docs-provider';
import type { getPageAgentSnapshot } from '../../schema/schema-service';

export type AgentPageSnapshot = Awaited<ReturnType<typeof getPageAgentSnapshot>> & {
  materials: ReturnType<typeof getManifestMaterials>;
};

export interface ContextHistoryProvider {
  listRecentMessages(
    conversationId: string,
    limit: number,
    beforeSequence: number,
  ): StoredMessage[] | Promise<StoredMessage[]>;
}

export interface ContextBudget {
  maxChars: number;
  maxHistoryMessages: number;
  maxHistoryChars: number;
  maxSchemaChars: number;
  maxDocsChars: number;
}

export interface AssembleContextInput {
  snapshot: AgentPageSnapshot;
  projectId?: string;
  pageId?: string;
  conversationId: string;
  currentRequest: string;
  beforeSequence: number;
  expectedWorkingVersion?: number;
  summary?: string;
  docsQuery?: string;
  docsVersion?: string;
}

export interface AssembledAgentContext {
  version: '1';
  savedRevisionId: string | null;
  projectId?: string;
  pageId?: string;
  currentWorkingVersion: number;
  loginPageId?: string;
  systemPolicy: string;
  currentRequest: string;
  history: readonly Readonly<{
    role: StoredMessage['role'];
    status: StoredMessage['status'];
    text: string;
    sequence: number;
  }>[];
  summarySlot?: string;
  materialCatalog?: string;
  flowNodeCatalog?: string;
  logicSummary: string;
  flowGuide?: string;
  schemaOutline: string;
  schemaFragment: string;
  productDocs: readonly ProductDocSnippet[];
  sizeChars: number;
  truncated: Readonly<{ history: boolean; schema: boolean; docs: boolean; summary: boolean }>;
}

const DEFAULT_BUDGET: ContextBudget = {
  maxChars: 40_000,
  maxHistoryMessages: 16,
  maxHistoryChars: 10_000,
  maxSchemaChars: 20_000,
  maxDocsChars: 5_000,
};

const cap = (value: string, maxChars: number): { value: string; truncated: boolean } => {
  if (value.length <= maxChars) return { value, truncated: false };
  return { value: `${value.slice(0, Math.max(0, maxChars - 1))}…`, truncated: true };
};

const messageText = (message: StoredMessage): string => {
  return message.content.blocks
    .filter(
      (block): block is Extract<(typeof message.content.blocks)[number], { type: 'text' }> =>
        block.type === 'text',
    )
    .map((block) => block.text)
    .join('\n');
};

const recentHistory = (messages: readonly StoredMessage[], budget: ContextBudget) => {
  const candidates = messages.slice(Math.max(0, messages.length - budget.maxHistoryMessages));
  const selected: Array<{
    role: StoredMessage['role'];
    status: StoredMessage['status'];
    text: string;
    sequence: number;
  }> = [];
  let remaining = budget.maxHistoryChars;
  let truncated = messages.length > candidates.length;
  for (let index = candidates.length - 1; index >= 0; index -= 1) {
    if (remaining <= 0) {
      truncated = true;
      break;
    }
    const message = candidates[index]!;
    const raw = messageText(message);
    if (!raw) continue;
    const text = cap(raw, remaining);
    if (text.value.length === 0) {
      truncated = true;
      break;
    }
    selected.unshift({
      role: message.role,
      status: message.status,
      text: text.value,
      sequence: message.sequence,
    });
    remaining -= text.value.length;
    truncated ||= text.truncated;
    if (remaining <= 0) break;
  }
  return { selected, truncated };
};

export const outline = (schema: OrigamixPageSchema): string => {
  const typeCounts = new Map<string, number>();
  const rootChildIds = schema.layout.structure[schema.layout.root] ?? [];
  for (const element of Object.values(schema.elements)) {
    typeCounts.set(element.type, (typeCounts.get(element.type) ?? 0) + 1);
  }
  return JSON.stringify({
    rootElementId: schema.layout.root,
    rootChildIds: rootChildIds.length <= 20 ? rootChildIds : [],
    rootChildCount: rootChildIds.length,
    elementCount: Object.keys(schema.elements).length,
    materialTypeCounts: Object.fromEntries(
      [...typeCounts].sort(([left], [right]) => left.localeCompare(right)),
    ),
    flowCount: Object.keys(schema.flows).length,
    bindingCount: schema.bindElements.length,
  });
};

const docsSize = (docs: readonly ProductDocSnippet[]): number => {
  return docs.reduce((total, doc) => total + doc.snippet.length + doc.title.length, 0);
};

export const logicSummary = (schema: OrigamixPageSchema): string => {
  const summary = {
    flowCount: Object.keys(schema.flows).length,
    bindingCount: schema.bindElements.length,
    variableCount: schema.context.globalVariables.length,
    bindings: schema.bindElements.slice(0, 8),
    globalVariableNames: schema.context.globalVariables
      .slice(0, 8)
      .map((value) =>
        value && typeof value === 'object' && 'name' in value && typeof value.name === 'string'
          ? value.name
          : null,
      ),
    truncated: schema.bindElements.length > 8 || schema.context.globalVariables.length > 8,
  };
  const json = JSON.stringify(summary);
  return json.length <= 2_000
    ? json
    : JSON.stringify({
        ...summary,
        bindings: [],
        globalVariableNames: [],
        truncated: true,
      });
};

const totalSize = (context: Omit<AssembledAgentContext, 'sizeChars'>): number => {
  return JSON.stringify(context).length;
};

// Discard optional references before reducing the authoritative Schema fragment.
const fitContext = (
  context: Omit<AssembledAgentContext, 'sizeChars'>,
  maxChars: number,
): AssembledAgentContext => {
  let sizeChars = totalSize(context);
  if (sizeChars > maxChars && context.productDocs.length) {
    context.productDocs = [];
    context.truncated = { ...context.truncated, docs: true };
    sizeChars = totalSize(context);
  }
  if (sizeChars > maxChars && context.materialCatalog && context.materialCatalog.length > 1_000) {
    context.materialCatalog = cap(context.materialCatalog, 1_000).value;
    sizeChars = totalSize(context);
  }
  if (sizeChars > maxChars && context.history.length) {
    context.history = [];
    context.truncated = { ...context.truncated, history: true };
    sizeChars = totalSize(context);
  }
  if (sizeChars > maxChars && context.summarySlot) {
    delete context.summarySlot;
    context.truncated = { ...context.truncated, summary: true };
    sizeChars = totalSize(context);
  }
  if (sizeChars > maxChars) {
    context.flowNodeCatalog = '{"truncated":true}';
    context.logicSummary = '{"truncated":true}';
    context.flowGuide =
      '先读取 get_page_logic_context、get_flow_node_manifest 和完整 get_event_flow；使用局部绑定，保留无关逻辑。';
    sizeChars = totalSize(context);
  }
  const trim = (key: 'schemaFragment' | 'materialCatalog') => {
    let value = context[key];
    while (sizeChars > maxChars && value) {
      value = value.slice(0, Math.max(0, value.length - (sizeChars - maxChars) - 1));
      context[key] = value;
      sizeChars = totalSize(context);
    }
  };
  if (sizeChars > maxChars) {
    trim('schemaFragment');
    if (context.schemaFragment) context.schemaFragment = context.schemaFragment.slice(0, -1) + '…';
    context.truncated = { ...context.truncated, schema: true };
    sizeChars = totalSize(context);
  }
  trim('materialCatalog');
  if (sizeChars > maxChars)
    throw new AgentEngineError(
      'BUDGET_EXCEEDED',
      '当前请求与页面上下文超过预算，请缩短请求或拆分修改',
    );
  return { ...context, sizeChars };
};

export class ContextAssembler {
  private readonly budget: ContextBudget;
  constructor(
    private readonly historyProvider: ContextHistoryProvider,
    private readonly docsProvider: ProductDocsProvider,
    budget: Partial<ContextBudget> = {},
  ) {
    this.budget = { ...DEFAULT_BUDGET, ...budget };
    if (this.budget.maxChars < 2_000) throw new Error('Context maxChars 不能小于 2000');
  }

  async assemble(input: AssembleContextInput): Promise<AssembledAgentContext> {
    const { working: current, manifest } = input.snapshot;
    if (
      input.expectedWorkingVersion !== undefined &&
      input.expectedWorkingVersion !== current.workingVersion
    ) {
      throw conflict('页面草稿已更新，请重新发起 Agent 请求');
    }

    const historyResult = recentHistory(
      await this.historyProvider.listRecentMessages(
        input.conversationId,
        this.budget.maxHistoryMessages + 1,
        input.beforeSequence,
      ),
      this.budget,
    );
    const schema = cap(JSON.stringify(compactPage(current.schema)), this.budget.maxSchemaChars);
    const summary = input.summary ? cap(input.summary, 3_000) : undefined;
    let docs = input.docsQuery
      ? this.docsProvider.search({
          query: input.docsQuery,
          version: input.docsVersion,
          maxSnippetChars: this.budget.maxDocsChars,
        })
      : [];
    let docsTruncated = docs.some(({ truncated }) => truncated);
    while (docsSize(docs) > this.budget.maxDocsChars && docs.length > 0) {
      docs = docs.slice(0, -1);
      docsTruncated = true;
    }

    const { materials } = input.snapshot;
    const loginPageId = manifest.shell.loginPageId;
    const materialCatalog = JSON.stringify(
      materials.agentCatalog.map(({ type, title }) => ({ type, title })),
    );
    const context: Omit<AssembledAgentContext, 'sizeChars'> = {
      version: '1',
      savedRevisionId: current.revisionId,
      currentWorkingVersion: current.workingVersion,
      ...(loginPageId ? { loginPageId } : {}),
      ...(input.projectId ? { projectId: input.projectId } : {}),
      ...(input.pageId ? { pageId: input.pageId } : {}),
      systemPolicy: SYSTEM_POLICY,
      currentRequest: input.currentRequest,
      history: historyResult.selected,
      ...(summary ? { summarySlot: summary.value } : {}),
      materialCatalog,
      flowNodeCatalog: JSON.stringify(
        flowNodeManifests.map(({ type, title }) => ({ type, title })),
      ),
      flowGuide:
        FLOW_GENERATION_GUIDE +
        '\n项目页面导航（只读，不得猜测页面 ID）：' +
        JSON.stringify(materials.navigation ?? null) +
        '\n项目应用配置摘要：' +
        JSON.stringify(applicationSummary(manifest.application)) +
        '\nnavigatePage 仅使用 {pageId} 跳转当前项目的明确页面；没有登录或返回原访问页等隐式目标。app.name 读取声明的应用变量，setGlobalVariable 使用 scope=app。认证成功由路由守卫跳转，退出在 customJS 中调用 app.auth.clear()。',
      logicSummary: logicSummary(current.schema),
      schemaOutline: outline(current.schema),
      schemaFragment: schema.value,
      productDocs: docs,
      truncated: {
        history: historyResult.truncated,
        schema: schema.truncated,
        docs: docsTruncated,
        summary: summary?.truncated ?? false,
      },
    };

    return fitContext(context, this.budget.maxChars);
  }
}
