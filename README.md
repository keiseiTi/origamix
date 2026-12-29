# Origamix

用对话和画布搭建 React 应用。比如做一个患者管理页，可以让项目助手建页，在编辑器里调整查询表单和表格，再通过逻辑流连接按钮、弹窗和接口。交付的是可独立安装、运行和部署的 React 源码。

[快速开始](site/docs/start/first-page.md) · [患者管理实战](site/docs/tutorial/index.md) · [架构设计](site/docs/architecture/index.md) · [扩展开发](site/docs/extend/index.md) · [开发与贡献](site/docs/contribute/index.md)

## 在本机打开工作台

准备 Node.js 24.15.0 至 24.x 和 pnpm 10。首次运行在仓库根目录执行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Electron 窗口打开后选择一个空目录，初始化项目并创建页面。拖入一个按钮，修改文案，进入预览检查。可视化编辑无需 API Key。使用 AI 时，先在「设置 → 模型」选择供应商并配置密钥。

## 把修改交给使用者

编辑成功后，工作台会保留可继续修改的草稿（Working）。预览读取这份草稿。点击「保存」留下版本（Revision）。从历史恢复只更新草稿，重新确认后再保存。

| 你要做什么   | 如何启动                                                                                                        | 如何交付                                         |
| ------------ | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| 编辑本机目录 | `pnpm dev`                                                                                                      | 保存后点「应用到项目」，更新该页的 `schema.json` |
| 在浏览器开发 | 配置 [MySQL](packages/app/README.md#浏览器开发配置)，运行 `pnpm dev:web`                                        | 导出项目已保存页面的源码 ZIP                     |
| 单用户自托管 | 按 [Web 部署说明](packages/app/README.md#部署正式-web-宿主) 配置环境，运行 `pnpm build:web` 和 `pnpm start:web` | 下载 ZIP，解压后可在桌面端继续编辑               |

两种开发宿主默认共用前端端口 9685，请分别启动。桌面端的本地编辑记录与 Web 的 MySQL 记录各自独立。源码 ZIP 不携带对话和版本历史。

在生成项目目录执行 `pnpm install`、`pnpm dev`。如果独立运行的内容与预览不同，先核对是否保存并应用了目标版本。详见[运行生成项目](site/docs/start/generated-project.md)。

## 第一次读代码

先分清三种页面状态。Working 是当前草稿，Revision 是主动保存的版本。桌面端应用版本后才更新项目文件，Web 端从已保存版本导出源码。预览可以先看到草稿。

```mermaid
flowchart LR
  Editor[画布编辑] --> Ops[页面操作列表]
  Agent[页面助手] --> Ops
  Ops --> Check[服务端校验与版本检查]
  Check --> Working[Working 草稿]
  Working --> Preview[Runtime 预览]
  Working -->|保存版本| Revision[Revision]
  Revision -->|桌面端应用| Files[项目文件]
  Revision -->|Web 导出| Zip[源码 ZIP]
```

建议先读[从需求创建项目的测试](packages/app/test/components/project-agent/create-from-requirement.test.tsx)。它用模拟接口演示了一次完整操作，能直接看到用户点了什么、后端收到什么，以及什么时候才会开始生成。

1. **创建项目。** [创建对话框](packages/app/src/features/project/dialogs/create-project-modal.tsx) 调用 `projectsService.create`。按需求创建时，先把需求存成项目会话草稿。[接口导入](packages/app/src/features/project/dialogs/initial-api-import.tsx) 使用刚创建的项目 ID。
2. **提交需求。** [项目会话](packages/app/src/features/project-agent/use-project-agent.ts) 组装历史、提交和页面刷新。跟进 [useProjectSubmission](packages/app/src/features/project-agent/session/use-project-submission.ts) 可以找到 `reviewPlan` 和请求标识，再从 [HTTP 路由](packages/server/src/http/project-agent-routes.ts) 进入[服务端启动逻辑](packages/server/src/agent/project/project-start.ts)。
3. **看懂运行结果。** 一次提交对应一个 Run，Run 包含多个步骤。创建页面和生成内容可以同属一页。[分组规则](packages/app/src/features/project-agent/project-run-view.ts) 决定哪些步骤显示在一起，[任务面板](packages/app/src/features/project-agent/project-agent-run-steps.tsx) 决定显示哪些操作。
4. **确认或继续。** 计划与删除确认走 [project-decide](packages/server/src/agent/project/project-decide.ts)。补充信息、重试和跳过走 [project-resume](packages/server/src/agent/project/project-resume.ts)，具体步骤判断在 [resume-step](packages/server/src/agent/project/resume-step.ts)。用[项目助手测试](packages/server/test/agent/project-agent-service.test.ts) 核对重复提交和失败恢复。

安装依赖后，在仓库根目录运行以下命令验证这个例子。

```sh
pnpm build:libs
pnpm --filter @origamix/app exec vitest run test/components/project-agent
pnpm --filter @origamix/server exec vitest run test/agent/project-agent-service.test.ts
```

## 从现象定位代码

| 想查的问题                 | 按顺序阅读                                                                                                                                                                                                                                                                                | 对照测试                                                                                                                         |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 画布修改如何写入草稿       | [编辑会话](packages/editor/src/session/editor-session.ts) → [生成操作](packages/app/src/features/editor/derive-schema-operations.ts) → [串行提交](packages/app/src/features/editor/working-draft-sync.ts) → [校验并写入](packages/server/src/schema/schema-service.ts)                    | [草稿同步](packages/app/test/components/editor/use-working-draft.test.tsx)                                                       |
| 重连后消息为什么没有重复   | [页面会话](packages/app/src/features/page-agent/use-agent-chat.ts) → [历史与实时事件合并](packages/app/src/features/page-agent/agent-chat-state.ts) → [滚动位置](packages/app/src/features/page-agent/use-conversation-scroll.ts)                                                         | [消息状态](packages/app/test/components/agent-chat/agent-chat-state.test.ts)                                                     |
| 导入接口为什么需要确认     | [变更计算](packages/app/src/features/api-center/changes.ts) → [影响分析](packages/server/src/projects/shared/api-review.ts) → [流程引用](packages/server/src/schema/reference-inspection.ts)                                                                                              | [接口中心](packages/app/test/components/project-settings/api-center.test.tsx)                                                    |
| 物料为什么不能安装         | [物料目录](packages/app/src/features/material-center/use-material-catalog.ts) → [物料路由](packages/server/src/http/material-routes.ts) → [版本安装](packages/server/src/materials/install.ts)                                                                                            | [物料中心](packages/server/test/projects/material-center.test.ts)                                                                |
| 逻辑流可以修改哪些属性     | [设置节点](packages/editor/src/flow-editor/nodes/setter-fields.tsx) → [物料清单](packages/materials/antd/manifest.ts) → [运行时状态](packages/runtime/src/core/material-state.ts)                                                                                                         | [物料能力](packages/materials/test/antd/registry.test.ts)                                                                        |
| 接口响应为什么被拒绝       | [接口契约](packages/shared/src/project/api-catalog.ts) → [请求节点](packages/runtime/src/core/request-node.ts) → [项目请求](packages/runtime/src/core/app/project-request.ts)                                                                                                             | [逻辑节点](packages/runtime/test/logic-nodes.test.ts)                                                                            |
| 保存后项目文件为什么没变化 | [版本操作](packages/app/src/features/workspace/hooks/page-revision-actions.ts) → [桌面应用到项目](packages/server/src/schema/project-apply-service.ts) 或 [Web 导出快照](packages/server/src/projects/export/project-export-snapshot.ts) → [生成应用入口](packages/template/src/main.tsx) | [桌面写入](packages/server/test/schema/project-apply-service.test.ts) · [导出交付](packages/server/test/integration/delivery.ts) |

## 跟读一次页面编辑

1. **修改属性。** 从 [editor-core](packages/editor/src/core/editor-core.ts) 的 `setSchema` 开始。新编辑先转换、校验，再记录历史。撤销和重做直接校验历史结果。[editor-store](packages/editor/src/session/editor-store.ts) 一次发布文档、选区、历史状态和弹层。
2. **保存草稿。** [useWorkingDraft](packages/app/src/features/editor/use-working-draft.ts) 接收编辑，安排延迟保存。[working-draft-sync](packages/app/src/features/editor/working-draft-sync.ts) 处理写入和响应丢失。[useWorkingSession](packages/app/src/features/editor/use-working-session.ts) 的 `decideWorkingLoad` 决定收到共享版本通知时能否重新加载。普通保存保留当前画布的撤销历史。
3. **切换会话。** [useAgentChat](packages/app/src/features/page-agent/use-agent-chat.ts) 组织页面助手的发送和重试。任务跳转、后台更新和重新激活后的会话刷新集中在 [useConversationNavigation](packages/app/src/features/page-agent/use-conversation-navigation.ts)。

桌面端删除页面时，从 [ProjectService](packages/server/src/projects/desktop/project-service.ts) 的 `processPageDeletion` 看加锁和执行顺序。预检和实际删除共用[删除检查](packages/server/src/projects/desktop/page-deletion.ts)，只有执行删除才会归档文件。中断后如何重试见[项目服务测试](packages/server/test/projects/project-service.test.ts)。

## 排查页面生成、预览和交付

| 现象                             | 从哪里开始读                                                                                                                                                                                                                                                            |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent 反复尝试修复               | [执行循环](packages/server/src/agent/page/run-executor.ts) 每轮先核对提交结果。[修复决策](packages/server/src/agent/page/run-repair.ts) 区分操作校验失败、草稿版本冲突和缺少终态提交。[用量记录](packages/server/src/agent/page/run-usage.ts) 单独统计每轮模型调用。    |
| Agent 已完成，页面内容与预期不同 | 在 [schema-service](packages/server/src/schema/schema-service.ts) 跟读 `applyWorkingSchemaOperations`。它在页面锁内核对版本，`resolveCommitCandidate` 区分已暂存的完整页面和待执行的编辑操作。                                                                          |
| 预览诊断缺少记录                 | [预览通道](packages/app/src/features/preview/use-preview-channel.ts) 选择当前窗口和端口，[消息解析](packages/app/src/preview/observation-protocol.ts) 校验格式，[观测记录](packages/app/src/features/preview/preview-observations.ts) 核对会话和序号，最多保留 100 条。 |
| 页面可以编辑但交付检查失败       | 先看 [inspectDeliveryState](packages/server/src/schema/schema-delivery.ts)，区分草稿未保存、已保存但未应用、项目文件被外部修改。                                                                                                                                        |
| Web 项目访问被拒绝               | 从 [WebProjectService](packages/server/src/projects/web/web-project-service.ts) 的 `allowed` 核对工作区和操作权限。扩展权限读取由[项目仓储](packages/server/src/projects/web/web-project-repository.ts) 在同一事务内执行。                                              |

## 按任务找代码

| 任务                       | 入口                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------------- |
| 改窗口、授权或工作台交互   | [Desktop](apps/desktop/README.md) · [App](packages/app/README.md) · [UI](packages/ui/README.md) |
| 改画布、属性面板或页面组件 | [Editor](packages/editor/README.md) · [Materials](packages/materials/README.md)                 |
| 改 Agent、草稿提交或协议   | [Server](packages/server/README.md) · [Shared](packages/shared/README.md)                       |
| 改页面执行与生成应用       | [Runtime](packages/runtime/README.md) · [Template](packages/template/README.md)                 |
| 修改使用指南与实战         | [Site](site/README.md)                                                                          |

## 新增功能时，代码放在哪里

以物料列表为例，按数据流找对应的文件。只改一个筛选条件时，可以直接从第 4 步读起。

1. **定义契约。** [Shared](packages/shared/src/material/package.ts) 定义 `MaterialQuerySchema`，由它推导请求类型。响应使用 `MaterialList`。跨包使用的契约从 [Shared 入口](packages/shared/src/index.ts) 导出。
2. **读取数据。** [HTTP 路由](packages/server/src/http/material-routes.ts) 校验入参并组装响应，[仓储](packages/server/src/materials/repository.ts) 查询数据库。涉及权限或多个写入步骤时，由对应的业务服务安排校验和事务。
3. **管理交互。** [客户端服务](packages/app/src/services/material-center.ts) 封装请求。[useMaterialCatalog](packages/app/src/features/material-center/use-material-catalog.ts) 管理搜索、翻页和异步操作，向组件提供翻页动作。
4. **显示结果。** [catalog-view](packages/app/src/features/material-center/catalog-view.ts) 按来源和关键词筛选物料。[列表](packages/app/src/features/material-center/index.tsx) 和[卡片](packages/app/src/features/material-center/material-card.tsx) 负责渲染与点击事件。[交互测试](packages/app/test/materials/material-center.test.tsx) 展示了切换分类后如何验证页码和操作按钮。

同一功能的文件放在一起，用具体职责命名。App 跨多级目录时使用 `@/`，跨包从直接依赖的公开入口导入。类型使用 `import type` 或具名导入中的 `type`。可在根目录运行 `pnpm exec eslint packages/app/src/features/material-center` 快速检查这个例子。

### 从现有功能开始扩展

| 想做的改动       | 阅读顺序                                                                                                                                                                                                                                                                                   | 验证重点                                                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 新增内置物料     | 参考按钮的[组件](packages/materials/antd/button/index.tsx)和[配置](packages/materials/antd/button/material-config.ts)，检查[编辑器注册](packages/materials/antd/editor.ts)和[运行时入口](packages/materials/antd/runtime.ts)                                                               | 运行 `pnpm --filter @origamix/materials manifest:generate`，核对默认属性、可写字段和事件。生成文件由脚本维护。                                              |
| 新增流程节点     | 从[节点定义](packages/shared/src/flow/flow-node-manifest.ts)中的 `condition` 跟到[属性面板](packages/editor/src/flow-editor/nodes/node-properties.tsx)、[引用校验](packages/server/src/schema/validation/flow-reference-validation.ts)和[执行器](packages/runtime/src/core/logic-nodes.ts) | [节点契约测试](packages/shared/test/flow/flow-node-manifest.test.ts)核对合法及非法配置，[执行测试](packages/runtime/test/logic-nodes.test.ts)验证运行结果。 |
| 修改新建页面流程 | [页面表单](packages/app/src/features/project/dialogs/page-form-modal.tsx) → [客户端请求](packages/app/src/services/projects.ts) → [页面路由](packages/server/src/http/page-routes.ts) → [共享创建规则](packages/server/src/projects/shared/page-creation.ts)                               | 检查重复路径、创建失败后的状态和桌面端、Web 端的保存结果。                                                                                                  |
| 新增项目接口字段 | [接口契约](packages/shared/src/project/api-catalog.ts) → [接口编辑表单](packages/app/src/features/api-center/forms.tsx) → [项目路由](packages/server/src/http/project-routes.ts) → [影响检查](packages/server/src/projects/shared/api-review.ts)                                           | 验证已有页面引用、保存后重新打开和[预览请求](packages/runtime/src/core/request-node.ts)。                                                                   |

## 提交前验证

运行 `pnpm check`，依次检查公共库、文档接口、lint、类型、测试和构建。修改站点后另跑 `pnpm site:build`。单独核对文档和已构建的公开入口可运行 `pnpm docs:check`。按变更范围选择[集成检查与发布命令](site/docs/contribute/checks.md)。

许可证为 MIT。
