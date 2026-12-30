---
title: Editor：统一编辑器
description: 画布、属性面板、大纲树与逻辑流共用一个编辑包和编辑会话。
---

# Editor：统一编辑器

## 职责与入口

`packages/editor` 拥有页面画布、属性面板、大纲树、逻辑流、编辑公共组件与事务转换。可视化与逻辑模式保留在同一个包，不单独发布 FlowEditor。

组件和公共类型只从根入口导入，样式使用独立入口：

```tsx
import { Editor, CodeEditor, EditorView, useEditor } from '@origamix/editor';
import '@origamix/editor/styles.css';
```

## 宿主与编辑会话

宿主用 `useEditor({ initialSchema, materials, onChange })` 创建实例，然后交给 `<Editor editor={editor} />`。切换文档时，通过调用组件的 React `key` 创建新会话。工具栏由宿主组装，读状态可用 `useEditorSelector`。

App 收到 `onChange(schema, { mode })` 后，从快照生成操作并提交 Working。切模式之前，App 用 `beforeViewChange` 等待待提交编辑；提交失败时留在当前视图。

## 契约与执行

节点身份、默认值和参数格式来自 Shared。表单只编辑 HyperValue 与函数参数，执行归 Runtime；Server 根据当前契约校验数据。公开组件复用 [UI](/architecture/ui)，Monaco worker 由 Editor 按需加载，宿主构建器处理 worker 导入。

具体操作见[可视化编辑](/guide/editor)与[逻辑流与函数配置](/guide/flow-editor)。
