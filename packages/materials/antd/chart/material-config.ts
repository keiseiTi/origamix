import { lazy } from 'react';
import { defineMaterial } from '../definition/define-material';
import { validateAntdMaterialProps } from '../validation';

export default defineMaterial({
  type: 'chart',
  title: '分类统计图',
  layout: { display: 'block' },
  role: 'display',
  description: '用横向条形图比较分类数值，或用环形图显示各项占比。',
  keywords: ['图表', '占比', '统计', '条形图', '环形图'],
  usage: '通过 items 设置分类和数值，可用接口请求和设置组件属性节点更新。',
  constraints: ['最多 100 条，label 为非空字符串，value 为非负有限数值。'],
  acceptsChildren: false,
  defaultProps: {
    title: '分类统计',
    mode: 'bar',
    items: [
      { label: '已完成', value: 32 },
      { label: '处理中', value: 12 },
      { label: '待处理', value: 6 },
    ],
  },
  context: {
    variables: [],
    writable: [{ name: 'items', description: '分类数据数组，每项包含 label 和 value' }],
    actions: [],
    events: [],
  },
  Component: lazy(() => import('./index')),
  editorConfig: {
    panels: [
      {
        title: '图表设置',
        configs: [
          { field: 'title', label: '标题', uiType: 'input' },
          {
            field: 'mode',
            label: '图表类型',
            uiType: 'select',
            props: {
              options: [
                { label: '横向条形图', value: 'bar' },
                { label: '环形占比图', value: 'share' },
              ],
            },
          },
          { field: 'unit', label: '单位', uiType: 'input' },
          {
            field: 'items',
            label: '分类数据',
            uiType: 'json',
            validateValue: (items) => validateAntdMaterialProps('chart', { items })[0]?.message,
            schema: {
              type: 'array',
              maxItems: 100,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['label', 'value'],
                properties: {
                  label: { type: 'string', minLength: 1 },
                  value: { type: 'number', minimum: 0 },
                },
              },
            },
          },
        ],
      },
    ],
  },
});
