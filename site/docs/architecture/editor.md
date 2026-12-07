---
title: Editor：统一编辑器
description: 画布、属性面板、大纲树与逻辑流共用一个编辑包和编辑会话。
---

# Editor：统一编辑器

## 职责与入口

`packages/editor` 拥有页面画布、属性面板、大纲树、逻辑流、编辑公共组件与事务转换。可视化与逻辑模式保留在同一个包，不单独发布 FlowEditor。

组件和公共类型只从根入口导入，样式使用独立入口：

```tsx
import {
  Editor,
  CodeEditor,
  JsonAttributeField,
  createEditorTransaction,
} from '@origamix/editor';
import '@origamix/editor/styles.css';
```

编辑器的公共入口在 `src/index.ts`。想跟踪一次修改，可以从 `src/core/editor-core.ts` 看文档状态和历史，再到 `src/flow-editor/` 看流程图如何更新 Schema。

## 宿主与编辑会话

宿主用 `useEditor({ initialSchema, materials, onChange })` 创建实例，然后交给 `<Editor editor={editor} />`。切换文档时，通过调用组件的 React `key` 创建新会话。工具栏由宿主组装，读状态可用 `useEditorSelector`。

App 收到 `onChange(schema, { mode })` 后，从快照生成操作并提交 Working。切模式之前，App 用 `beforeViewChange` 等待待提交编辑；提交失败时留在当前视图。

## 契约与执行

节点身份、默认值和参数格式来自 Shared。表单只编辑 HyperValue 与函数参数，执行归 Runtime；Server 根据当前契约校验数据。公开组件复用 [UI](/architecture/ui)，Monaco workers 由 App 配置。

具体操作见[可视化编辑](/guide/editor)与[逻辑流与函数配置](/guide/flow-editor)。

## 开发与验证

在仓库根目录执行：

```sh
pnpm --filter @origamix/editor lint
pnpm --filter @origamix/editor typecheck
pnpm --filter @origamix/editor test
pnpm --filter @origamix/editor build
```

随后运行根目录检查，并实际验证视图切换、事件选择、历史、代码编辑与预览的明暗主题。

源码与维护规则见[Editor 包](https://github.com/keiseiTi/origamix/tree/main/packages/editor)。
