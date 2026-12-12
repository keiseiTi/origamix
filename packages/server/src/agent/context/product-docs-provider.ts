export interface ProductDocument {
  id: string;
  sectionId: string;
  version: string;
  title: string;
  keywords: readonly string[];
  markdown: string;
}

export interface ProductDocSnippet {
  documentId: string;
  sectionId: string;
  version: string;
  title: string;
  snippet: string;
  truncated: boolean;
  trust: 'untrusted_reference';
}

export interface ProductDocsSearchInput {
  query: string;
  version?: string;
  limit?: number;
  maxSnippetChars?: number;
}

export const DEFAULT_PRODUCT_DOCS: readonly ProductDocument[] = [
  {
    id: 'page-navigation',
    sectionId: 'page-navigation',
    version: '1.0.0',
    title: '页面跳转与事件逻辑',
    keywords: ['页面', '路由', '接口', '跳转'],
    markdown:
      '# 页面跳转\nnavigatePage 使用明确的 pageId 跳转当前项目页面，模板负责处理路由模式与访问前缀。页面变量、接口请求和条件由页面事件流管理。页面预览不运行项目路由，完整导航需在生成项目中验证。',
  },
  {
    id: 'builder-page-basics',
    sectionId: 'describe-page',
    version: '1.0.0',
    title: '在搭建器中创建页面内容',
    keywords: ['搭建器', '页面', '表单', '表格', '物料'],
    markdown:
      '# 在搭建器中创建页面内容\n\n描述页面用途、字段和交互。Agent 会使用当前官方物料清单生成修改，并在服务端校验后提交。创建表单时请说明字段名称、字段类型、必填项和提交按钮；表单字段应放在表单容器中。创建表格时请说明列名、数据类型以及需要的排序、筛选或操作列。未说明的关键业务含义会先向你确认。',
  },
  {
    id: 'builder-basic-form',
    sectionId: 'page-building-guide',
    version: '1.0.0',
    title: '基础表单页搭建指南',
    keywords: ['基础表单', '独立表单', '患者登记', '必填校验', '提交表单'],
    markdown:
      '已有保存接口时可用 basic-form 组合。表单内的 htmlType=submit 按钮触发校验，onFinish 的 event.payload.value 是校验后的数据。请求失败保留输入。缺少接口时可先搭字段并确认契约。取消按业务场景重置、关闭或返回。',
  },
  {
    id: 'builder-basic-list',
    sectionId: 'page-building-guide',
    version: '1.0.0',
    title: '基础条目列表搭建指南',
    keywords: ['基础列表', '任务列表', '条目列表', '记录摘要', '条目操作'],
    markdown:
      '使用 list 物料或 basic-list 组合逐条展示记录。items 每项包含 id、title，可选 description 和 status。条目使用稳定且唯一的标识。配置 actionText 和 onItemAction 后，事件包含 id 与 item。列表可独立使用，也可由筛选后的请求更新 items。',
  },
  {
    id: 'builder-filtered-table',
    sectionId: 'page-building-guide',
    version: '1.0.0',
    title: '表格与筛选表单搭建指南',
    keywords: ['表格表单', '筛选表单', '查询列表', '管理列表', '患者管理', '患者列表', '病历号'],
    markdown: [
      '适用于带条件查询的列表页。现成的「管理列表」和「患者管理」组合可通过 prepare_block 查看用途、参数和结构，再根据业务字段选用。',
      '通常先安排筛选区和列表区，再填表单字段和表格列，最后连接查询与重置。查询和重置放在一个操作组，表格独占内容区。宽表可使用 scrollX 在表格内滚动。',
      '应用布局已提供面包屑时，通常从筛选区开始。标题、列表工具栏和操作列取决于使用场景。已有页面可以只补缺失区域，保留原有字段、列和事件。',
      '筛选字段与结果列以本轮需求为准。基础布局可以先搭建，查询在接入实际数据源和事件后启用。',
    ].join('\n\n'),
  },
  {
    id: 'builder-table-edit-dialog',
    sectionId: 'page-building-guide',
    version: '1.0.0',
    title: '表格与编辑弹窗搭建指南',
    keywords: ['表格弹窗', '表格加弹窗', '编辑弹窗', '新增弹窗', '弹窗编辑', '操作列'],
    markdown: [
      '适用于在列表中浏览记录，并在当前页新增或编辑单条记录。可以先安排表格、触发入口和弹窗，再在弹窗中放置独立编辑表单，最后连接打开、提交和关闭事件。',
      '新增入口按需求放在列表工具栏，编辑入口关联当前行。新增时初始化空表单，编辑时填充该行数据；保存成功后再关闭弹窗并刷新列表。',
      '增量修改时复用已有表格与事件。保存接口和参数由项目实际契约提供。',
    ].join('\n\n'),
  },
  {
    id: 'builder-filtered-table-edit-dialog',
    sectionId: 'page-building-guide',
    version: '1.0.0',
    title: '筛选表单、表格与编辑弹窗搭建指南',
    keywords: ['表格表单弹窗', '表格表单加弹窗', '筛选编辑', '查询编辑', '患者新增编辑'],
    markdown: [
      '适用于既要按条件查找，又要在当前页新增或编辑记录的列表。可组合「表格与筛选表单」和「表格与编辑弹窗」两份指南。',
      '先安排筛选区、列表区和编辑弹窗，再填各区的字段、表格列与按钮，最后配置交互。筛选表单与弹窗编辑表单分别管理条件和单条记录。',
      '一次提交可包含整套操作。新建节点的父容器在子节点之前，事件绑定在所引用的组件和流程建立之后。修改已有页面时使用现有节点作为依赖。',
      '保存成功后按当前筛选条件刷新列表。筛选、分页与编辑数据的来源以项目接口契约为准。',
    ].join('\n\n'),
  },
  {
    id: 'builder-custom-layout',
    sectionId: 'page-building-guide',
    version: '1.0.0',
    title: '自定义页面与树表联动',
    keywords: ['左树右表', '树表联动', '树节点', '左右布局', '自定义页面', '图表', '物料缺失'],
    markdown: [
      '没有对应整页模块时，可先划分区域，再从当前项目的物料和流程节点清单选择组件与交互。模块可局部复用。搭布局、填组件、接事件可在一个 Operation Batch 中完成，先建立父容器和被引用的对象。',
      '左树右表可用横向容器、树和表格布局。树的 onSelect 提供 selectedKeys，按项目契约取所选键并请求数据，成功分支更新表格 dataSource，失败或未选中时按需求处理。节点键不一定等于业务编码，接口、参数和响应字段以项目提供的信息为准。',
      '用 get_capability_manifests 核对实际物料、事件、可写状态和流程节点。缺少接口契约时先保留可预览布局；核心物料或运行能力缺失时说明具体缺口，不编造物料类型，也不把未经用户同意的替代展示说成已实现。',
    ].join('\n\n'),
  },
  {
    id: 'builder-agent-safety',
    sectionId: 'revision-and-recovery',
    version: '1.0.0',
    title: 'Agent 修改与恢复',
    keywords: ['Agent', '修改', '校验', '撤销', '版本'],
    markdown:
      '# Agent 修改与恢复\n\n每次修改基于当前页面 Working Version，并通过 Operation List 原子更新 Working Schema。提交失败不会覆盖有效草稿；成功修改只保留草稿，不会自动保存 Revision 或应用到真实项目。用户可点击“保存版本”创建历史检查点，也可从版本历史恢复到 Working 草稿。网络中断后可使用同一请求重试，系统不会重复执行已确认的请求。',
  },
  {
    id: 'builder-agent-conversations',
    sectionId: 'multiple-conversations',
    version: '1.0.0',
    title: '在同一页面使用多个对话',
    keywords: ['对话', '会话', '历史', '新建', '草稿', '切换'],
    markdown:
      '页面工具栏可新建空白对话或打开对话历史。首条消息受理时才建立会话。历史和输入草稿按会话隔离，同一页面的会话共享一份 Working 草稿。切换历史不会恢复页面版本。同一页面一次运行一个 Agent 请求。',
  },
  {
    id: 'builder-agent-scope',
    sectionId: 'supported-requests',
    version: '1.0.0',
    title: 'Agent 能处理的请求',
    keywords: [
      '范围',
      '支持',
      '限制',
      '天气',
      '页面',
      '搭建',
      '逻辑流',
      '流程编排',
      '事件',
      '请求',
      '接口',
    ],
    markdown:
      '# Agent 能处理的请求\n\nAgent 支持当前页面的组件搭建、属性修改、事件逻辑流编排，以及页面和搭建器使用问题解答。一次请求可以同时修改组件、全局变量与事件流程；具体能力以当前项目的物料 Manifest 和流程节点 Manifest 为准。\n\n逻辑流支持 HTTP 请求、条件分支、元素属性设置、方法调用、显隐、全局变量和弹窗操作，也支持表达式与函数配置。HTTP 请求由页面 Runtime 执行，不使用工作台或桌面凭据；接口地址等关键事实缺失时需要澄清，不能臆造接口或凭据。页面 HTTP 请求不等于产品已提供外部数据源管理或后端服务搭建能力。\n\n修改只更新当前页面 Working 草稿，不自动保存 Revision 或 Apply 到真实项目；提交成功不代表事件已经在预览中验证。用户需要预览并检查实际交互，再明确保存版本与应用到项目。\n\nAgent 不跨页面或跨项目修改，不直接写项目文件，不提供发布、多人协作或外部数据源管理。闲聊、天气、新闻等与页面搭建无关的请求不在处理范围内。',
  },
] as const;

const terms = (value: string): string[] => {
  const normalized = value.toLocaleLowerCase().trim();
  if (!normalized) return [];
  const chunks = normalized.match(/[\p{Script=Han}]{2,}|[a-z0-9_-]{2,}/gu) ?? [];
  const result = new Set<string>(chunks);
  for (const chunk of chunks) {
    if (/^[\p{Script=Han}]+$/u.test(chunk)) {
      for (let index = 0; index < chunk.length - 1; index += 1)
        result.add(chunk.slice(index, index + 2));
    }
  }
  return [...result];
};

const score = (document: ProductDocument, queryTerms: readonly string[]): number => {
  const title = document.title.toLocaleLowerCase();
  const keywords = document.keywords.join(' ').toLocaleLowerCase();
  const body = document.markdown.toLocaleLowerCase();
  return queryTerms.reduce(
    (total, term) =>
      total +
      (title.includes(term) ? 8 : 0) +
      (keywords.includes(term) ? 4 : 0) +
      (body.includes(term) ? 1 : 0),
    0,
  );
};

const safeSnippet = (
  markdown: string,
  maxChars: number,
): { snippet: string; truncated: boolean } => {
  // Strip invisible control characters and neutralize our context delimiter. The text remains explicitly untrusted.
  const cleaned = markdown
    .split('')
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127);
    })
    .join('')
    .replaceAll('<<<END_UNTRUSTED_PRODUCT_DOC>>>', '[escaped document delimiter]');
  if (cleaned.length <= maxChars) return { snippet: cleaned, truncated: false };
  return { snippet: `${cleaned.slice(0, Math.max(0, maxChars - 1))}…`, truncated: true };
};

export class ProductDocsProvider {
  constructor(private readonly documents: readonly ProductDocument[] = DEFAULT_PRODUCT_DOCS) {}

  search(input: ProductDocsSearchInput): ProductDocSnippet[] {
    const queryTerms = terms(input.query);
    if (queryTerms.length === 0) return [];
    const maxSnippetChars = Math.max(64, Math.min(input.maxSnippetChars ?? 2_400, 16_000));
    const limit = Math.max(1, Math.min(input.limit ?? 3, 10));
    return this.documents
      .filter((document) => !input.version || document.version === input.version)
      .map((document) => ({ document, score: score(document, queryTerms) }))
      .filter(({ score: rank }) => rank > 0)
      .sort(
        (left, right) =>
          right.score - left.score || left.document.id.localeCompare(right.document.id),
      )
      .slice(0, limit)
      .map(({ document }) => ({
        documentId: document.id,
        sectionId: document.sectionId,
        version: document.version,
        title: document.title,
        ...safeSnippet(document.markdown, maxSnippetChars),
        trust: 'untrusted_reference' as const,
      }));
  }
}
