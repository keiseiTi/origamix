import type { BlockDefinition } from '@origamix/shared';
import {
  basicForm,
  contentSection,
  endpoint,
  flow,
  fn,
  listInput,
  request,
  shell,
  status,
} from './schema';

export const formBlocks: readonly BlockDefinition[] = [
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
];
