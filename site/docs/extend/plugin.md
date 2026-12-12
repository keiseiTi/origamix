---
title: 编辑器插件
description: 在本地工作区扩展编辑会话和属性面板。
---

# 编辑器插件

插件在工作区内注册。默认情况下 `Editor` 自带视图。要加入宿主工具栏，传入自定义子元素，并在同一个 Provider 下保留一个 `EditorView`。

```tsx
import {
  Editor,
  EditorView,
  defineEditorPlugin,
  useEditor,
  type CreateEditorOptions,
} from '@origamix/editor';

const plugin = defineEditorPlugin({
  id: 'demo.session',
  setup: ({ signal }) => {
    const onEnd = () => console.info('编辑会话结束');
    signal.addEventListener('abort', onEnd, { once: true });
    return () => signal.removeEventListener('abort', onEnd);
  },
});

export const Canvas = ({ initialSchema, materials }: CreateEditorOptions) => {
  const editor = useEditor({ initialSchema, materials, plugins: [plugin] });
  return (
    <Editor editor={editor}>
      <EditorView />
    </Editor>
  );
};
```

在宿主组件中把 `plugins: [plugin]` 传入 `useEditor`，传入初始 Schema 和物料注册表。插件 ID 与已有插件重复时装配会失败。切换文档或注册表时重建会话，普通保存无需重新挂载。

属性面板可通过 `material.extend` 追加配置，再由 `material.getPanels` 根据祖先关系筛选。例如输入框只有在表单内才展示表单项设置。实现参考仓库的 `packages/materials/antd/plugins/form-plugin.ts`。

观察器只读取已接受的快照。所有修改通过 Editor 命令进入现有历史与 Working 提交链路，避免插件自行保存。详见[编辑器架构](/architecture/editor)。
