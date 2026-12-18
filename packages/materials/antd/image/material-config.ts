import { lazy } from 'react';
import { defineMaterial } from '../definition/define-material';

export default defineMaterial({
  type: 'image',
  title: '图片',
  layout: { display: 'inline' },
  role: 'display',
  description: '展示 Logo、插图或验证码图片。',
  keywords: ['图片', 'Logo', '验证码'],
  usage: '使用 HTTP(S) 或项目相对地址。',
  constraints: [],
  acceptsChildren: false,
  defaultProps: { alt: '图片', fit: 'contain', height: 96 },
  context: {
    variables: [{ name: 'src', description: '图片地址' }],
    writable: [{ name: 'src', description: '图片地址' }],
    actions: [],
    events: [{ name: 'onClick', description: '点击图片', params: [] }],
  },
  Component: lazy(() => import('./index')),
  editorConfig: {
    panels: [
      {
        title: '属性',
        configs: [
          { field: 'src', label: '图片地址', uiType: 'input' },
          { field: 'alt', label: '替代文本', uiType: 'input' },
          { field: 'height', label: '高度（px）', uiType: 'number', props: { min: 1 } },
          {
            field: 'fit',
            label: '填充方式',
            uiType: 'select',
            props: {
              options: [
                { label: '完整显示', value: 'contain' },
                { label: '裁剪铺满', value: 'cover' },
                { label: '拉伸', value: 'fill' },
              ],
            },
          },
        ],
      },
    ],
  },
});
