import { lazy } from 'react';
import { defineMaterial } from '../definition/define-material';

export default defineMaterial({
  type: 'progress',
  title: '进度条',
  layout: { display: 'block' },
  role: 'display',
  description: '使用线形、圆形或仪表盘展示任务完成百分比。',
  keywords: ['进度条', '完成率', '百分比'],
  usage: '设置 percent 展示进度，可通过设置组件属性节点动态更新。',
  constraints: ['percent 为 0 到 100 的数值，active 状态仅适用于线形进度条。'],
  acceptsChildren: false,
  defaultProps: { percent: 50, type: 'line', showInfo: true },
  context: {
    variables: [],
    writable: [{ name: 'percent', description: '完成百分比，范围为 0 到 100' }],
    actions: [],
    events: [],
  },
  Component: lazy(() => import('./index')),
  editorConfig: {
    panels: [
      {
        title: '进度设置',
        configs: [
          {
            field: 'percent',
            label: '完成百分比',
            uiType: 'number',
            props: { min: 0, max: 100 },
            schema: { type: 'number', minimum: 0, maximum: 100 },
          },
          {
            field: 'type',
            label: '类型',
            uiType: 'select',
            props: {
              options: [
                { label: '线形', value: 'line' },
                { label: '圆形', value: 'circle' },
                { label: '仪表盘', value: 'dashboard' },
              ],
            },
          },
          {
            field: 'status',
            label: '状态',
            uiType: 'select',
            props: {
              options: [
                { label: '正常', value: 'normal' },
                { label: '进行中', value: 'active' },
                { label: '成功', value: 'success' },
                { label: '异常', value: 'exception' },
              ],
            },
          },
          { field: 'showInfo', label: '显示数值或状态图标', uiType: 'checkbox' },
        ],
      },
    ],
  },
});
