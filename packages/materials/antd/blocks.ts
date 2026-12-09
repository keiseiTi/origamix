import {
  SCHEMA_VERSION,
  type BlockDefinition,
  type PageFlow,
  type PageFlowNode,
} from '@origamix/shared';

const fn = (body: string, params: Record<string, string> = {}) => ({
  type: 'function' as const,
  value: { body, params: Object.entries(params).map(([name, value]) => ({ name, value })) },
});
const flow = (steps: { type: string; props: Record<string, unknown> }[]): PageFlow => {
  const all = [{ type: 'start', props: {} }, ...steps];
  return {
    startId: 'n0',
    nodes: Object.fromEntries(
      all.map((step, i): [string, PageFlowNode] => [
        `n${i}`,
        {
          id: `n${i}`,
          ...step,
          prev: i ? [`n${i - 1}`] : [],
          next: i < all.length - 1 ? [`n${i + 1}`] : [],
        },
      ]),
    ),
  };
};
const request = (method: 'post' | 'get', body: string, params: Record<string, string>) => ({
  type: 'interfaceRequest',
  props: {
    url: { type: 'string', value: '' },
    method,
    headers: fn("return { 'Content-Type': 'application/json' };"),
    queryParams: fn(method === 'get' ? body : 'return {};', method === 'get' ? params : {}),
    bodyParams: fn(method === 'post' ? body : 'return null;', method === 'post' ? params : {}),
  },
});
const shell = (
  elements: BlockDefinition['schema']['elements'],
  structure: Record<string, string[]>,
  flows: Record<string, PageFlow>,
  bindElements: BlockDefinition['schema']['bindElements'],
): BlockDefinition['schema'] => ({
  elements,
  layout: { root: 'root', structure },
  flows,
  bindElements,
  context: { globalVariables: [] },
  extensions: { origamix: { schemaVersion: SCHEMA_VERSION } },
});
const endpoint = (flowIds: string[], nodeId: string) => [
  {
    name: 'endpoint',
    label: '接口地址（返回 JSON）',
    paths: flowIds.map((id) => ['flows', id, 'nodes', nodeId, 'props', 'url', 'value']),
  },
];
const status = (nodeId: string) => ({
  type: 'setElementProps',
  props: {
    setters: [
      {
        elementId: 'status',
        propName: 'text',
        value: fn("return response.ok ? '请求成功' : (response.error || '请求失败，请重试');", {
          response: `result.${nodeId}`,
        }),
      },
    ],
  },
});

const listBlock = ({
  id,
  title,
  description,
  fields,
  columns,
  emptyText,
}: {
  id: string;
  title: string;
  description: string;
  fields: BlockDefinition['schema']['elements'];
  columns: { title: string; dataIndex: string; width: number }[];
  emptyText: string;
}): BlockDefinition => ({
  id,
  title,
  description,
  parameters: [],
  schema: shell(
    {
      root: {
        type: 'container',
        props: {
          alias: title,
          heightConfig: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          padding: 12,
          surface: 'layout',
        },
      },
      filters: {
        type: 'container',
        props: {
          alias: '筛选区',
          heightConfig: 'auto',
          display: 'flex',
          flexDirection: 'column',
          padding: 12,
          surface: 'content',
        },
      },
      form: { type: 'form', props: { alias: '筛选表单', layout: 'vertical', gridColumns: 'auto' } },
      ...fields,
      actions: {
        type: 'container',
        props: {
          alias: '筛选操作',
          heightConfig: 'auto',
          display: 'flex',
          flexDirection: 'row',
          justifyContent: 'flex-end',
          gap: 8,
        },
      },
      search: { type: 'button', props: { text: '查询', type: 'primary', disabled: true } },
      reset: { type: 'button', props: { text: '重置' } },
      list: {
        type: 'container',
        props: { alias: '列表区', heightConfig: 'auto', padding: 12, surface: 'content' },
      },
      table: {
        type: 'table',
        props: {
          alias: '列表',
          rowKey: 'id',
          columns,
          scrollX: columns.reduce((total, column) => total + column.width, 0),
          emptyText,
          pagination: false,
        },
      },
    },
    {
      root: ['filters', 'list'],
      list: ['table'],
      filters: ['form', 'actions'],
      form: Object.keys(fields),
      actions: ['search', 'reset'],
    },
    {
      reset: flow([
        {
          type: 'customJS',
          props: { value: fn('return reset();', { reset: 'method.form.resetFields' }) },
        },
      ]),
    },
    [{ id: 'reset', event: 'onClick', flowId: 'reset' }],
  ),
});

const listInput = (fieldName: string, fieldLabel: string) => ({
  type: 'input',
  props: { fieldName, fieldLabel, placeholder: `请输入${fieldLabel}`, layoutWidth: 'fill' },
});

const listSelect = (
  fieldName: string,
  fieldLabel: string,
  options: { label: string; value: string }[],
) => ({
  type: 'select',
  props: {
    fieldName,
    fieldLabel,
    options,
    allowClear: true,
    placeholder: `请选择${fieldLabel}`,
    layoutWidth: 'fill',
  },
});

const basicForm = {
  type: 'form',
  props: { alias: '录入表单', layout: 'vertical', gridColumns: 'auto' },
};

const contentSection = (alias: string) => ({
  type: 'container',
  props: { alias, heightConfig: 'auto', padding: 12, surface: 'content' },
});

const definitions: readonly BlockDefinition[] = [
  {
    id: 'login-form',
    title: '登录表单',
    description: '账号密码表单校验与接口请求；结果通过页面事件流展示。',
    parameters: endpoint(['login'], 'n2'),
    schema: shell(
      {
        root: { type: 'form', props: { layout: 'vertical', alias: '登录表单' } },
        account: {
          type: 'input',
          props: {
            fieldName: 'username',
            fieldLabel: '账号',
            fieldRequired: true,
            placeholder: '请输入账号',
            layoutWidth: 'fill',
          },
        },
        password: {
          type: 'input',
          props: {
            fieldName: 'password',
            fieldLabel: '密码',
            fieldRequired: true,
            type: 'password',
            placeholder: '请输入密码',
            layoutWidth: 'fill',
          },
        },
        submit: { type: 'button', props: { text: '登录', type: 'primary' } },
        status: { type: 'text', props: { text: '请填写账号和密码' } },
      },
      { root: ['account', 'password', 'submit', 'status'] },
      {
        login: flow([
          {
            type: 'customJS',
            props: { value: fn('return validate();', { validate: 'method.root.validateFields' }) },
          },
          request('post', 'return values;', { values: 'result.n1' }),
          status('n2'),
        ]),
      },
      [{ id: 'submit', event: 'onClick', flowId: 'login' }],
    ),
  },
  {
    id: 'search-table',
    title: '搜索表格',
    description:
      '搜索、重置及服务端分页。接口参数 keyword/page/pageSize，响应为 { items, total }。',
    parameters: endpoint(['search', 'reset', 'paginate'], 'n2'),
    schema: shell(
      {
        root: {
          type: 'container',
          props: {
            heightConfig: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
            alias: '搜索表格',
          },
        },
        form: { type: 'form', props: { layout: 'inline' } },
        keyword: {
          type: 'input',
          props: { fieldName: 'keyword', fieldLabel: '关键词', placeholder: '搜索关键词' },
        },
        search: { type: 'button', props: { text: '搜索', type: 'primary' } },
        reset: { type: 'button', props: { text: '重置' } },
        table: {
          type: 'table',
          props: {
            rowKey: 'id',
            columns: [{ title: '名称', dataIndex: 'name' }],
            paginationMode: 'remote',
            pagination: { current: 1, pageSize: 10, total: 0 },
          },
        },
        status: { type: 'text', props: { text: '点击搜索加载数据' } },
      },
      { root: ['form', 'table', 'status'], form: ['keyword', 'search', 'reset'] },
      Object.fromEntries(
        ['search', 'reset', 'paginate'].map((kind) => [
          kind,
          flow([
            {
              type: 'customJS',
              props: {
                value:
                  kind === 'reset'
                    ? fn('return reset();', { reset: 'method.form.resetFields' })
                    : fn('return null;'),
              },
            },
            request(
              'get',
              kind === 'paginate'
                ? 'return { ...values, page: event.pagination.current, pageSize: event.pagination.pageSize };'
                : 'return { ...values, page: 1, pageSize: size };',
              kind === 'paginate'
                ? { values: 'state.form.value', event: 'event.payload' }
                : { values: 'state.form.value', size: 'state.table.pagination.pageSize' },
            ),
            {
              type: 'condition',
              props: {
                judgment: fn('return response.ok;', { response: 'result.n2' }),
                condition: [
                  { value: true, nextNode: 'n4' },
                  { value: false, nextNode: 'failure' },
                ],
              },
            },
            {
              type: 'setElementProps',
              props: {
                setters: [
                  {
                    elementId: 'table',
                    propName: 'dataSource',
                    value: fn(
                      "if (!Array.isArray(response.data.items)) throw new Error('接口需返回 items 数组'); return response.data.items;",
                      { response: 'result.n2' },
                    ),
                  },
                  {
                    elementId: 'table',
                    propName: 'pagination',
                    value: fn(
                      kind === 'paginate'
                        ? 'return { current: event.pagination.current, pageSize: event.pagination.pageSize, total: response.data.total };'
                        : 'return { current: 1, pageSize: size, total: response.data.total };',
                      kind === 'paginate'
                        ? { response: 'result.n2', event: 'event.payload' }
                        : { response: 'result.n2', size: 'state.table.pagination.pageSize' },
                    ),
                  },
                ],
              },
            },
            status('n2'),
          ]),
        ]),
      ),
      [
        { id: 'search', event: 'onClick', flowId: 'search' },
        { id: 'reset', event: 'onClick', flowId: 'reset' },
        { id: 'table', event: 'onChange', flowId: 'paginate' },
      ],
    ),
  },
  listBlock({
    id: 'management-list',
    title: '管理列表',
    description:
      '适合中后台列表页。从响应式筛选区开始，查询与重置成组，表格独占一行。无需接口参数，查询接入数据源后启用。',
    fields: { keyword: listInput('keyword', '关键词') },
    columns: [{ title: '名称', dataIndex: 'name', width: 240 }],
    emptyText: '暂无数据',
  }),
  listBlock({
    id: 'patient-management',
    title: '患者管理',
    description:
      '患者列表页面骨架，包含姓名、病历号、性别、就诊科室和登记日期筛选。无需接口参数，查询接入数据源后启用。',
    fields: {
      name: listInput('name', '患者姓名'),
      medicalRecordNo: listInput('medicalRecordNo', '病历号'),
      gender: listSelect('gender', '性别', [
        { label: '男', value: 'male' },
        { label: '女', value: 'female' },
      ]),
      department: listSelect('department', '就诊科室', []),
      registrationDate: {
        type: 'datePickerRange',
        props: { fieldName: 'registrationDate', fieldLabel: '登记日期', layoutWidth: 'fill' },
      },
    },
    columns: [
      { title: '病历号', dataIndex: 'medicalRecordNo', width: 144 },
      { title: '患者姓名', dataIndex: 'name', width: 132 },
      { title: '性别', dataIndex: 'gender', width: 80 },
      { title: '年龄', dataIndex: 'age', width: 80 },
      { title: '联系电话', dataIndex: 'phone', width: 152 },
      { title: '就诊科室', dataIndex: 'department', width: 144 },
      { title: '登记日期', dataIndex: 'registrationDate', width: 144 },
      { title: '在院状态', dataIndex: 'status', width: 112 },
    ],
    emptyText: '暂无患者数据',
  }),
  {
    id: 'form-section',
    title: '表单区块',
    description: '可编辑的录入字段区。按业务需求配置字段、校验和提交事件。',
    parameters: [],
    schema: shell(
      { root: contentSection('表单区'), form: basicForm, name: listInput('name', '名称') },
      { root: ['form'], form: ['name'] },
      {},
      [],
    ),
  },
  {
    id: 'edit-dialog',
    title: '编辑弹窗',
    description:
      '插入页面根节点下。使用 open 控制显示，打开前通过表单方法填充值或重置，确认时绑定真实保存流程。',
    parameters: [],
    schema: shell(
      {
        root: { type: 'modal', props: { title: '编辑记录', showFooter: false } },
        form: basicForm,
        name: listInput('name', '名称'),
      },
      { root: ['form'], form: ['name'] },
      {},
      [],
    ),
  },
  {
    id: 'record-details',
    title: '信息描述区',
    description: '用于详情页的只读信息区。可添加字段并通过事件流设置展示文本。',
    parameters: [],
    schema: shell(
      {
        root: {
          ...contentSection('信息描述区'),
          props: { ...contentSection('信息描述区').props, display: 'grid', gridColumns: 'auto' },
        },
        name: { type: 'text', props: { type: 'paragraph', text: '名称：—' } },
        status: { type: 'text', props: { type: 'paragraph', text: '状态：—' } },
      },
      { root: ['name', 'status'] },
      {},
      [],
    ),
  },
  {
    id: 'basic-form',
    title: '基础表单页',
    description: '必填校验、提交与取消。填写实际保存接口，失败保留输入。取消清空当前输入。',
    parameters: endpoint(['submit'], 'n2'),
    schema: shell(
      {
        root: contentSection('基础表单'),
        form: { type: 'form', props: { layout: 'vertical' } },
        name: {
          type: 'input',
          props: {
            fieldName: 'name',
            fieldLabel: '名称',
            fieldRequired: true,
            layoutWidth: 'fill',
          },
        },
        actions: {
          type: 'container',
          props: {
            heightConfig: 'auto',
            display: 'flex',
            flexDirection: 'row',
            justifyContent: 'flex-end',
            gap: 8,
          },
        },
        submit: { type: 'button', props: { text: '提交', type: 'primary', htmlType: 'submit' } },
        cancel: { type: 'button', props: { text: '取消' } },
        status: { type: 'text', props: { type: 'paragraph', text: '' } },
      },
      { root: ['form'], form: ['name', 'status', 'actions'], actions: ['cancel', 'submit'] },
      {
        submit: flow([
          {
            type: 'setElementProps',
            props: {
              setters: [
                {
                  elementId: 'submit',
                  propName: 'loading',
                  value: { type: 'boolean', value: true },
                },
              ],
            },
          },
          request('post', 'return event.value;', { event: 'event.payload' }),
          {
            type: 'setElementProps',
            props: {
              setters: [
                {
                  elementId: 'submit',
                  propName: 'loading',
                  value: { type: 'boolean', value: false },
                },
              ],
            },
          },
          status('n2'),
        ]),
        cancel: flow([
          {
            type: 'customJS',
            props: { value: fn('return reset();', { reset: 'method.form.resetFields' }) },
          },
          {
            type: 'setElementProps',
            props: {
              setters: [
                { elementId: 'status', propName: 'text', value: { type: 'string', value: '' } },
              ],
            },
          },
        ]),
      },
      [
        { id: 'form', event: 'onFinish', flowId: 'submit' },
        { id: 'cancel', event: 'onClick', flowId: 'cancel' },
      ],
    ),
  },
  {
    id: 'basic-list',
    title: '基础列表',
    description: '逐条展示记录的内容区，可配置标题、摘要、状态和操作，按需接入筛选。',
    parameters: [],
    schema: shell(
      {
        root: contentSection('基础列表'),
        list: { type: 'list', props: { items: [], emptyText: '暂无记录' } },
      },
      { root: ['list'] },
      {},
      [],
    ),
  },
];
// The failure branch reports the error without replacing retained table data.
for (const pageFlow of Object.values(definitions[1]!.schema.flows)) {
  pageFlow.nodes.n3!.next.push('failure');
  pageFlow.nodes.failure = {
    id: 'failure',
    type: 'setElementProps',
    props: status('n2').props,
    prev: ['n3'],
    next: [],
  };
}

const management = definitions.find(({ id }) => id === 'management-list')!.schema;

export const antdBlocks: readonly BlockDefinition[] = [
  ...definitions,
  {
    id: 'filter-section',
    title: '筛选区',
    description: '独立的筛选表单和操作组。通过表单值对接数据列表，配置数据源后启用查询。',
    parameters: [],
    schema: shell(
      {
        ...Object.fromEntries(
          ['form', 'keyword', 'actions', 'search', 'reset'].map((id) => [
            id,
            management.elements[id]!,
          ]),
        ),
        root: management.elements.filters!,
      },
      { root: ['form', 'actions'], form: ['keyword'], actions: ['search', 'reset'] },
      management.flows,
      management.bindElements,
    ),
  },
  {
    id: 'data-list',
    title: '数据列表',
    description: '带主题背景和内边距的表格区。可按业务接入查询条件、数据源及分页。',
    parameters: [],
    schema: shell(
      { root: management.elements.list!, table: management.elements.table! },
      { root: ['table'] },
      {},
      [],
    ),
  },
];
