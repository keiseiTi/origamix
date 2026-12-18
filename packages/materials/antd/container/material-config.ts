import { spacingStylePanel } from './spacing-panel';
import { getContainerLayoutConfigs } from './layout-panel';
import { gridColumnsConfig } from '../grid/config';
import { lazy } from 'react';
import { defineMaterial } from '../definition/define-material';

const ContainerMaterial = defineMaterial({
  type: 'container',
  layout: { display: 'block' },
  title: '容器',
  defaultProps: { heightConfig: 'fixed', height: 200, gridColumns: '2' },
  context: { variables: [], writable: [], actions: [], events: [] },
  description: '用于组织其他元素并控制区域尺寸和间距。',
  keywords: ['容器', '布局', '分区'],
  role: 'layout',
  acceptsChildren: true,
  usage: '用作页面区域或多个物料的父级容器。',
  constraints: [
    '固定高度仅在 heightConfig 为 fixed 时使用。',
    '普通定位下，display 为 grid 时按 gridColumns 为直接子元素分列。',
  ],
  Component: lazy(() => import('./index')),
  editorConfig: {
    panels: [
      {
        title: '属性',
        configs: [
          ...getContainerLayoutConfigs(true),
          { ...gridColumnsConfig, linkageShow: [{ field: 'display', value: 'grid' }] },
          {
            label: '高度配置',
            field: 'heightConfig',
            uiType: 'select',
            props: {
              options: [
                { label: '固定高度', value: 'fixed' },
                { label: '自适应', value: 'auto' },
              ],
            },
          },
          {
            schema: { type: 'number', minimum: 0 },
            label: '高度（px）',
            field: 'height',
            uiType: 'number',
            linkageShow: [{ field: 'heightConfig', value: 'fixed' }],
          },
        ],
      },
      {
        ...spacingStylePanel,
        configs: [
          {
            field: 'surface',
            label: '背景',
            uiType: 'select',
            props: {
              options: [
                { label: '透明', value: undefined },
                { label: '布局底色', value: 'layout' },
                { label: '内容底色', value: 'content' },
              ],
            },
          },
          { field: 'backgroundImage', label: '背景图片地址', uiType: 'input' },
          { field: 'viewport', label: '至少占满视口高度', uiType: 'checkbox' },
          { field: 'shadow', label: '阴影', uiType: 'checkbox' },
          { field: 'radius', label: '圆角（px）', uiType: 'number', props: { min: 0 } },
          ...(spacingStylePanel.configs ?? []),
        ],
      },
    ],
  },
});

export default ContainerMaterial;
