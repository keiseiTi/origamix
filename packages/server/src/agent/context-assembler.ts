import { SYSTEM_POLICY } from './context/system-policy';
import { AgentEngineError } from './agent-engine';
import { loadProjectMaterials } from '../projects/project-materials';
import { flowNodeManifests, type OrigamixPageSchema } from '@origamix/shared';
import { FLOW_GENERATION_GUIDE } from './flow-guidance';
import { conflict } from '../errors';
import type { StoredMessage } from '../conversations/conversation-repository';
import type { ProductDocSnippet, ProductDocsProvider } from './product-docs-provider';
import type { SchemaPageRef } from '../schema/schema-contracts';

export interface ContextSchemaReader {
  getCurrent(page: SchemaPageRef): Promise<{
    schema: OrigamixPageSchema;
    revisionId: string;
    workingVersion: number;
  }>;
}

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
  page?: SchemaPageRef;
  projectId?: string;
  pageId?: string;
  conversationId: string;
  currentRequest: string;
  beforeSequence: number;
  expectedWorkingVersion?: number;
  summary?: string;
  docsQuery?: string;
  docsVersion?: string;
  includeEditGuidance?: boolean;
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

const outline = (schema: OrigamixPageSchema): string => {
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

const logicSummary = (schema: OrigamixPageSchema): string => {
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

export class ContextAssembler {
  private readonly budget: ContextBudget;
  constructor(
    private readonly schemaReader: ContextSchemaReader,
    private readonly historyProvider: ContextHistoryProvider,
    private readonly docsProvider: ProductDocsProvider,
    budget: Partial<ContextBudget> = {},
    private readonly readProjectNavigation?: (
      projectId: string,
    ) => Promise<import('@origamix/shared').ProjectNavigationInfo>,
    private readonly loadMaterials = loadProjectMaterials,
  ) {
    this.budget = { ...DEFAULT_BUDGET, ...budget };
    if (this.budget.maxChars < 2_000) throw new Error('Context maxChars 不能小于 2000');
  }

  async assemble(input: AssembleContextInput): Promise<AssembledAgentContext> {
    // This read intentionally happens on every assembly; no Schema is cached in conversation state.
    const { page } = input;
    if (!page) throw conflict('Agent 目标上下文不可用');
    const current = await this.schemaReader.getCurrent(page);
    if (!current) throw conflict('Agent 目标上下文不可用');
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
    const schema = cap(JSON.stringify(current.schema), this.budget.maxSchemaChars);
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

    // Only narrow, standalone questions use a smaller prompt. Mixed requests keep edit guidance.
    const question = input.currentRequest.trim().replace(/[？?。！!]+$/u, '');
    const isStandaloneQuestion =
      !input.includeEditGuidance &&
      /^(?:你是|你是谁|你能做什么|你可以做什么|(?:请)?(?:解释|介绍|说明)(?:一下)?(?:这个|当前)页面(?:的结构|的功能|是做什么的)?)$/u.test(
        question,
      );
    const materials = isStandaloneQuestion
      ? undefined
      : await this.loadMaterials(page.projectPath ?? page.projectId);
    const navigation = input.projectId
      ? await this.readProjectNavigation?.(input.projectId)
      : undefined;
    let materialCatalog = materials && JSON.stringify(materials.agentCatalog);
    let context: Omit<AssembledAgentContext, 'sizeChars'> = {
      version: '1',
      savedRevisionId: current.revisionId,
      currentWorkingVersion: current.workingVersion,
      ...(navigation?.loginPageId ? { loginPageId: navigation.loginPageId } : {}),
      ...(input.projectId ? { projectId: input.projectId } : {}),
      ...(input.pageId ? { pageId: input.pageId } : {}),
      systemPolicy: SYSTEM_POLICY,
      currentRequest: input.currentRequest,
      history: historyResult.selected,
      ...(summary ? { summarySlot: summary.value } : {}),
      ...(materials && {
        materialCatalog,
        flowNodeCatalog: JSON.stringify(
          flowNodeManifests.map(({ type, title, description, connections }) => ({
            type,
            title,
            description,
            connections,
          })),
        ),
        flowGuide:
          FLOW_GENERATION_GUIDE +
          '\n项目页面导航（只读，不得猜测页面 ID）：' +
          JSON.stringify(materials.navigation ?? null) +
          '\nnavigatePage 仅使用 {pageId} 跳转当前项目的明确页面；没有登录或返回原访问页等隐式目标。页面变量与请求仍由页面事件流管理。',
      }),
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

    // Stable final ceiling. Remove optional/reference context before reducing authoritative Schema.
    if (totalSize(context) > this.budget.maxChars && context.productDocs.length) {
      context = { ...context, productDocs: [], truncated: { ...context.truncated, docs: true } };
    }
    if (totalSize(context) > this.budget.maxChars && materialCatalog !== undefined) {
      materialCatalog = cap(materialCatalog, 1_000).value;
      context = { ...context, materialCatalog };
    }
    if (totalSize(context) > this.budget.maxChars && context.history.length) {
      context = { ...context, history: [], truncated: { ...context.truncated, history: true } };
    }
    if (totalSize(context) > this.budget.maxChars && context.summarySlot) {
      context = {
        ...context,
        summarySlot: undefined,
        truncated: { ...context.truncated, summary: true },
      };
    }
    if (totalSize(context) > this.budget.maxChars) {
      context = {
        ...context,
        flowNodeCatalog: '{"truncated":true}',
        logicSummary: '{"truncated":true}',
        flowGuide:
          '先读取 get_page_logic_context、get_flow_node_manifest 和完整 get_event_flow；使用局部绑定，保留无关逻辑。',
      };
    }
    if (totalSize(context) > this.budget.maxChars) {
      let fragment = context.schemaFragment;
      while (
        totalSize({ ...context, schemaFragment: fragment }) > this.budget.maxChars &&
        fragment.length > 0
      ) {
        const excess = totalSize({ ...context, schemaFragment: fragment }) - this.budget.maxChars;
        fragment = fragment.slice(0, Math.max(0, fragment.length - excess - 1));
      }
      context = {
        ...context,
        schemaFragment: fragment ? `${fragment.slice(0, -1)}…` : '',
        truncated: { ...context.truncated, schema: true },
      };
    }
    if (totalSize(context) > this.budget.maxChars && context.materialCatalog !== undefined) {
      let catalog = context.materialCatalog;
      while (
        totalSize({ ...context, materialCatalog: catalog }) > this.budget.maxChars &&
        catalog.length > 0
      ) {
        const excess = totalSize({ ...context, materialCatalog: catalog }) - this.budget.maxChars;
        catalog = catalog.slice(0, Math.max(0, catalog.length - excess - 1));
      }
      context = { ...context, materialCatalog: catalog };
    }
    const sizeChars = totalSize(context);
    if (sizeChars > this.budget.maxChars)
      throw new AgentEngineError(
        'BUDGET_EXCEEDED',
        '当前请求与页面上下文超过预算，请缩短请求或拆分修改',
      );
    return { ...context, sizeChars };
  }
}
