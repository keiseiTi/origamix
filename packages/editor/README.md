# @origamix/editor

用 `@origamix/editor` 在 React 应用里编辑页面 Schema。画布和流程图共用一份草稿，撤销和重做也走同一套历史。

## 安装与启动

在工作区消费包中声明 `"@origamix/editor": "workspace:*"` 和直接使用的 UI 依赖。通过 Vite 启动宿主。

## API 与用法

用 `useEditor` 创建实例。下例中的 schema 和 registration 由宿主提供，updateLocalDraft 接收通过校验的本地修改。

[会话](#会话) · [最小示例](#最小示例) · [插件](PLUGINS.md) · [检查](#检查)

```tsx
import { Editor, useEditor } from '@origamix/editor';

const PageEditor = () => {
  const editor = useEditor({
    initialSchema: schema,
    materials: registration,
    onChange: (draft) => updateLocalDraft(draft),
  });
  return <Editor editor={editor} />;
};
```

实例选项接收文档配置与宿主回调。`<Editor>` 接收实例以及可选的子元素和样式类。

在消费方的 Tailwind 样式入口导入：

```css
@import 'tailwindcss';
@import '@origamix/ui/styles.css';
@import '@origamix/editor/styles.css';
```

本包的工作区出口指向源码。构建生成 ESM 和类型声明。消费方使用与项目兼容的 Vite 构建以处理样式和 Monaco 的 Worker 导入。主题由 `theme` 指定，默认浅色。

### 自定义布局

```tsx
<Editor editor={editor}>
  <MyToolbar />
  <EditorView />
  <MyDialogs />
</Editor>
```

每个 `Editor` 连接一个编辑会话。工具栏、对话框和编辑区域可以作为同级组件，通过 `useEditorContext` 和 `useEditorSelector` 共享实例。传入 children 时，宿主指定完整布局并放置一个 `EditorView`。省略 children 时，`Editor` 自动渲染默认编辑区。

### Core 与 React UI

`src/core/editor-core.ts` 是包内文档引擎。它管理 Schema、选中节点 ID、校验、历史和变更事件，可脱离 React 和画布运行。[会话](src/session/editor-session.ts) 持有公开实例与独立的 [Zustand Store](src/session/editor-store.ts)。Core 与画布共用该 Store。组件通过 selectedId 派生选中元素，文档变更时同步更新历史与浮层。

### 会话

一次 `useEditor` 调用创建稳定实例，持有一份独立草稿、选中态、模式和历史。初始 Schema、物料和模式只在建立会话时读取。切页、确认重新读取或更换物料集时，宿主更新调用 `useEditor` 的组件的 React `key` 以重建编辑会话。保存回执、权限和主题更新不重建会话。宿主可以使用 `onViewChange` 和 `initialMode` 保留编辑模式。画布宽度通过 `EditorView viewportWidth={width}` 传入，省略时填满可用空间。

`onChange(schema, { mode })` 在 Schema 编辑、撤销或重做被接受后触发，提供独立快照。加载和选择变化不触发它。可选的同步 `validateSchema` 用于增加宿主约束。非法候选保留原草稿和历史。`beforeViewChange(mode)` 可等待宿主提交草稿，失败时保持当前视图。Editor 只消费通用的 `readOnly`、`targetSelection` 和 `pageNavigation` 等输入。

### 默认历史插件

每个实例内置 `editor.history`。插件保存通过校验的草稿修改产生的正向和逆向操作，视图和流程共用撤销、重做及状态。回放仍通过当前实例发布 `onChange`。宿主可以通过实例调用 `undo`、`redo`，使用 `useEditorSelector` 读取 `canUndo`、`canRedo`。

### 工作台与公开能力

宿主在 Editor 内组装工具栏，并通过 `useEditorContext()` 执行命令，通过 `useEditorSelector(selector)` 读取视图模式、撤销重做能力和只读状态。宿主可以用 `editor.getSchema()` 读取快照并自行保存。CodeEditor、SchemaEditor 和 GlobalVariablesEditor 可用于宿主工具弹窗。

### 物料

`materials` 接收 `EditorMaterialRegistration`，提供 Manifest、编辑物料分组和可选根物料。装配时校验物料类型、Manifest、默认属性和面板字段，编辑时校验候选 Schema。外部物料可以使用任意符合接口的 React 组件。物料扩展及 Form 示例见 [PLUGINS.md](PLUGINS.md)。

### 最小示例

[BasicEditorExample](examples/basic.tsx) 用普通 React 容器和按钮演示物料注册、宿主保存、撤销重做及三个工具组件。示例只依赖 Editor、Shared 和 React。宿主可将它作为页面组件渲染，并按上文导入样式。

### Origamix 工作台

[PageEditor](../app/src/features/editor/index.tsx) 提供会话 key、工具栏、模式切换前的 flush 和物料注册。App 从接收编辑后的快照派生 Operation Batch，维护 Working 提交队列、Revision 和 Apply，参见 [App 说明](../app/README.md)。

### 绑定项目接口

在页面和应用初始化流程外层通过 `ProjectApiContext.Provider` 注入项目 API 文档。接口请求节点按服务选择操作，按请求 Schema 生成 HyperInput，后续节点可选择经服务响应策略提取的数据字段。切换请求来源会重置当前节点的旧绑定和模拟契约。

## HyperInput

流程节点的取值字段统一使用 Shared 的 HyperValue。HyperInput 提供字符串、数字、布尔值、空值、上下文、表达式和函数。函数弹窗支持参数绑定、代码编辑、确认、取消和校验；编辑过程不执行代码。请求参数、条件、属性与变量设置、方法参数、显隐和自定义 JS 共用该输入与 Runtime 求值器；元素 ID、事件和连线等结构字段继续使用选择器。只有当前契约版本的 Schema 可以进入编辑会话。

逻辑流表单使用 Shared 定义的值类型与字段方式：请求头、查询参数、请求体使用函数；条件判断使用表达式或函数，不提供 JSON 类型或额外比较器。节点属性、增删、连线及编排变化均提交完整图快照，通过 `onChange(schema, { mode: 'logic' })` 通知宿主，由 App 决定立即进入 Working 队列。函数弹窗确认后才提交配置，取消保留原值。

## 源码阅读路线

| 要追踪的操作   | 入口与后续步骤                                                                                                                                                                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 插入或移动元素 | 从 [画布拖拽](src/components/canvas/apply-drop.ts) 或 [插件命令](src/session/editor-operations.ts) 进入，共用 [位置解析](src/schema/element-position.ts) 和 [元素修改](src/schema/element-mutations.ts)。同级移动的索引以移除原元素后的列表为准。 |
| 提交与撤销     | [Core](src/core/editor-core.ts) 在校验后发布文档。[浮层规则](src/session/overlay-state.ts) 根据选中 ID 计算可见浮层，[变更分析](src/core/describe-editor-changes.ts) 区分主动移动与兄弟元素位移。                                                 |
| 修改属性       | [属性面板](src/components/attribute-panel/use-attribute-panel.ts) 组合插件面板，[属性上下文](src/components/attribute-panel/attribute-context.ts) 计算可见事件、页签和字段。                                                                      |
| 修改逻辑流     | [画布会话](src/flow-editor/hooks/use-flow-canvas.ts) 连接 LogicFlow。[提交队列](src/flow-editor/flow-commit-queue.ts) 合并同一次操作产生的事件，[图同步](src/flow-editor/flow-graph-sync.ts) 记录实际接受的图。提交失败时会话恢复上一次有效图。   |

## 检查

运行根目录的 `pnpm check`。核心测试覆盖编辑验证、历史、失效命令和流程图转换。App 测试覆盖 Working 保存失败和跨会话响应。维护规则见 [AGENTS.md](AGENTS.md)。

## 动态组合模块

在 `EditorMaterialRegistration.blocks` 中注册 `EditorBlock`。静态模块直接使用 Shared 的 `BlockDefinition`。动态模块可提供 `configure.defaults`、`fields(values)` 和 `build(values)`，根据当前值返回可见的文本或选择字段，并生成纯数据模块。构建函数应保持纯函数行为，配置错误可抛出供面板展示。仅在受信任的物料注册代码中定义这些函数。

面板插入与拖拽使用同一份配置结果，经 `instantiateBlock` 分配标识并重写结构化引用，作为一次编辑进入历史记录。配置函数不会写入页面。

## 编辑事务与布局查询

- 校验回调接收独立副本。只有通过同步校验的候选页面会进入历史记录。连续的同组编辑按单调时钟计时，合并窗口为 600 毫秒。
- 页面提交后按当前物料和选中路径更新属性面板及弹窗。普通属性修改保留手动关闭状态。异步视图切换以当前连接中最后一次请求为准。
- 已发布的布局结构按对象身份缓存父节点和位置。修改子节点时必须创建新的结构对象及子节点数组。画布拖拽和命令接口共用容器限制。
- 宿主通过内部提交通知接收草稿副本。仅在订阅公开变更事件时计算元素差异。逻辑流在一次模型变动结束后合并提交，卸载前提交待处理的变动。
