import type { BlockDefinition } from '@origamix/shared';
import { fn, flow, request, shell, endpoint, status, listInput, listSelect } from './schema';

const filterSection = (rootId: string, fields: BlockDefinition['schema']['elements']) =>
  shell(
    {
      [rootId]: {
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
    },
    {
      [rootId]: ['form', 'actions'],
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
    rootId,
  );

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
}): BlockDefinition => {
  const filters = filterSection('filters', fields);
  return {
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
        ...filters.elements,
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
        ...filters.layout.structure,
      },
      filters.flows,
      filters.bindElements,
    ),
  };
};

export const searchTableBlock: BlockDefinition = {
  id: 'search-table',
  title: '搜索表格',
  description: '搜索、重置及服务端分页。接口参数 keyword/page/pageSize，响应为 { items, total }。',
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
};
for (const pageFlow of Object.values(searchTableBlock.schema.flows)) {
  pageFlow.nodes.n3!.next.push('failure');
  pageFlow.nodes.failure = {
    id: 'failure',
    type: 'setElementProps',
    props: status('n2').props,
    prev: ['n3'],
    next: [],
  };
}

export const managementBlocks = [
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
];
const management = managementBlocks.find(({ id }) => id === 'management-list')!.schema;

export const listSections: readonly BlockDefinition[] = [
  {
    id: 'filter-section',
    title: '筛选区',
    description: '独立的筛选表单和操作组。通过表单值对接数据列表，配置数据源后启用查询。',
    parameters: [],
    schema: filterSection('root', { keyword: listInput('keyword', '关键词') }),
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
