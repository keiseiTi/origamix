import { lazy } from 'react';
import { defineMaterial } from '../definition/define-material';
export default defineMaterial({
  type: 'schemaReference',
  title: 'Schema 引用',
  description: '固定版本的组合模块引用',
  keywords: ['组合模块', '引用'],
  role: 'display',
  layout: { display: 'block' },
  acceptsChildren: false,
  usage: '通过 prepare_block 插入已安装的 Schema 物料引用。',
  constraints: ['引用内容仅在运行时展开'],
  defaultProps: {},
  context: { variables: [], writable: [], events: [], actions: [] },
  Component: lazy(() => import('./index')),
  editorConfig: {
    panels: [
      {
        title: '引用信息',
        configs: [
          { field: 'materialName', hidden: true, uiType: 'input' },
          { field: 'materialVersion', hidden: true, uiType: 'input' },
          { field: 'bundle', hidden: true, uiType: 'input' },
          {
            field: 'parameters',
            hidden: true,
            uiType: 'input',
            schema: { type: 'object', additionalProperties: { type: 'string' } },
          },
        ],
      },
    ],
  },
});
