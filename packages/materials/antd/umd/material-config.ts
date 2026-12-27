import { lazy } from 'react';
import { defineMaterial } from '../definition/define-material';
export default defineMaterial({
  type: 'umd',
  title: '自定义组件',
  description: '物料中心安装的独立业务组件',
  keywords: ['UMD', '自定义组件'],
  role: 'display',
  layout: { display: 'block' },
  acceptsChildren: false,
  usage: '通过 prepare_block 展开已安装物料，仅编辑 settings 和 height。',
  constraints: ['保持物料名、版本和代码不变'],
  defaultProps: { height: 180, settings: '{}' },
  context: { variables: [], writable: [], events: [], actions: [] },
  Component: lazy(() => import('./index')),
  editorConfig: {
    panels: [
      {
        title: '组件配置',
        configs: [
          { field: 'materialName', hidden: true, uiType: 'input' },
          { field: 'materialVersion', hidden: true, uiType: 'input' },
          { field: 'css', hidden: true, uiType: 'input' },
          { field: 'bundle', hidden: true, uiType: 'input' },
          { field: 'settings', label: '参数 JSON', uiType: 'input' },
          { field: 'height', label: '高度（px）', uiType: 'number', props: { min: 1, max: 4096 } },
        ],
      },
    ],
  },
});
