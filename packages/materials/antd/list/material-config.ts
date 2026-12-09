import { lazy } from 'react';
import { defineMaterial } from '../definition/define-material';
import { validateAntdMaterialProps } from '../validation';

export default defineMaterial({
  type: 'list',
  title: '基础列表',
  layout: { display: 'block' },
  role: 'display',
  description: '按条目展示标题、摘要、状态与可选操作。',
  keywords: ['列表', '任务列表', '条目'],
  usage: '可独立使用或由筛选和请求流程更新 items。',
  constraints: ['每条记录的 id 应稳定且唯一。'],
  acceptsChildren: false,
  defaultProps: { items: [], emptyText: '暂无记录' },
  context: {
    variables: [],
    writable: [{ name: 'items', description: '列表记录' }],
    actions: [],
    events: [
      {
        name: 'onItemAction',
        description: '点击条目操作',
        params: [{ description: 'event.payload 包含当前记录的 id 和 item' }],
      },
    ],
  },
  Component: lazy(() => import('./index')),
  editorConfig: {
    panels: [
      {
        title: '属性',
        configs: [
          {
            field: 'items',
            label: '记录',
            uiType: 'json',
            validateValue: (items) => validateAntdMaterialProps('list', { items })[0]?.message,
            schema: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['id', 'title'],
                properties: {
                  id: { type: 'string', minLength: 1 },
                  title: { type: 'string', minLength: 1 },
                  description: { type: 'string' },
                  status: { type: 'string' },
                },
              },
            },
          },
          { field: 'actionText', label: '操作文案', uiType: 'input' },
          { field: 'emptyText', label: '空状态文案', uiType: 'input' },
        ],
      },
    ],
  },
});
