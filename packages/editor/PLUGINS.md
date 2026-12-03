# Editor 物料插件

用 `defineEditorPlugin` 声明插件，在 `useEditor({ plugins })` 注册。物料家族随注册数据提供的插件也会合并进同一列表。物料装配时捕获插件定义，ID 必须非空且唯一。需要更换物料或插件时，通过 React `key` 重建文档会话。

```tsx
import { defineEditorPlugin } from '@origamix/editor';

const plugin = defineEditorPlugin({
  id: 'example.form',
  material: {
    extend: ({ material }) => (material.formField ? { panels: [formItemPanel] } : undefined),
    getPanels: ({ material, ancestors, panels }) =>
      material.formField && !ancestors.some(({ material }) => material.type === 'form')
        ? panels.filter((panel) => panel.id !== formItemPanel.id)
        : panels,
  },
});
```

`extend` 在装配时追加面板和默认属性。面板 ID 可省略，声明后必须唯一。所有属性字段都要在对应 Manifest 中声明，插件补充的默认值须与 Manifest 一致。`getPanels` 可根据节点、最近父节点优先的祖先列表和已装配面板计算显示结果。两种回调均按右到左组合。

内置 [Ant Design Form 插件](../materials/antd/plugins/form-plugin.ts) 从编辑态物料入口注册。Manifest 和运行时入口使用既有物料协议。宿主在 Editor 内组装工具栏。编辑通知用 `onChange` 或 `editor.on`。公共能力见 [README.md](README.md)。

## 生命周期和文档扩展

- `setup({ editor, signal })` 可读取文档和注册监听，允许返回清理函数。画布卸载时中止 signal 并反向清理，旧挂载获得的命令随之失效。
- `schema.beforeChange` 同步转换提交候选，之后统一运行 Schema 和 Manifest 校验。校验失败时保留草稿和撤销历史。撤销重做重新发布变更事件。
- `schema.change` 和节点事件在提交成功后通知。监听器得到冻结快照。
- 需要自定义工具栏、顶部或底部内容时，将组件和 `EditorSurface` 一起放入 `Editor`。这些组件可使用同一个 Editor Context。

## 默认历史插件

`editor.history` 随 Editor 实例安装。它记录通过校验的编辑所产生的正向和逆向操作，合并同一字段的连续输入。撤销重做在回放校验通过后才移动历史条目。此 ID 由 Editor 保留。宿主通过实例命令实现撤销重做控件。
