# @origamix/server

Server 处理项目请求、页面草稿、版本、Apply 和 Agent。桌面和 Web 都通过本机 HTTP 访问后端，监听地址为 `127.0.0.1`。

## 外部接口扩展

在 `@origamix/server/runtime` 的 `startServer` 或 `@origamix/server/web-runtime` 的 `startWebServer` 启动参数中传入可选的 `extensions`。使用与核心一致的 TypeBox 版本，宿主直接声明依赖。

```ts
import type { ServerExtensions } from '@origamix/server/extensions';
import { Type } from '@sinclair/typebox';

const extensions: ServerExtensions = {
  routes: [
    ({ post }) => {
      post(
        'catalog/read',
        Type.Object({ id: Type.String() }, { additionalProperties: false }),
        ({ body }) => ({ id: body.id }),
      );
    },
  ],
};
```

[注册接口](src/http/extensions.ts)只允许同步注册静态 POST 路径，示例对应 `/api/v1/extensions/catalog/read`。每段以小写字母开头，可包含小写字母、数字和连字符。重复路径或非法路径导致启动失败。处理器接收校验后的 `body` 与 `requestId`，直接返回业务数据，沿用核心的宿主认证、响应封装和错误处理。扩展负责自身的业务授权。

Web 宿主还可从 `@origamix/server/extensions` 导入 `WebAccess`、`RequestIdentity` 与 `DatabaseExtension` 类型，按需向 `startWebServer` 注入以下参数。

- `identity`（`IdentityProvider`）在宿主认证和请求校验后接收请求 ID 和 Cookie。它必须从可信会话解析 `subject` 和可选的 `workspaceId`。标识为 1 到 128 位字母、数字或 `_@.:-`，无效身份返回 401。自部署默认空间为 `default`，未接入身份服务时主体为 `self-hosted`。不要从业务请求体获取项目归属。
- `accessPolicy` 根据身份、方法、路由模板、路径参数、查询参数和请求体判断是否放行。只有显式返回 `true` 才会执行处理器。策略也覆盖健康检查、事件流与导出。策略及扩展处理器均可读取标准化的 `actor`。禁止记录 Cookie 或含凭证的请求体。
- `projectAccessPolicy`（`ProjectAccessPolicy`）接收 `actor`、项目归属、`action` 和当前 Drizzle 事务。默认允许同空间访问。接入多用户时由宿主实现空间成员和项目授权。列表逐项检查 `read`，创建检查 `create`，已有项目的修改与删除在锁内检查 `write` 或 `delete`，导出单独检查 `export`。权限可能被并发撤销时，策略须在该事务内锁定相应授权记录。扩展路由可通过 `router.transaction` 复用 Web 连接池，回调成功时提交，抛错时回滚，回调结束后不得保留事务对象。
- `databaseExtensions` 按顺序声明唯一的 `name`、正整数版本 `version`、非空 `tables` 和 `initialize(connection)`。可选的 `beforeProjectDelete(transaction, projectId)` 在项目锁和权限校验完成后、项目删除前执行，使用同一事务清理扩展记录。抛错会回滚本次删除。扩展名以小写字母开头，后接小写字母、数字、下划线或短横线，最多 64 位。表名以 `ext_` 开头，后接小写字母及小写字母、数字或下划线，总长不超过 64。建库锁内先检查核心，再检查已有扩展，只为新扩展调用初始化。每次启动必须声明已安装扩展。版本、表清单或物理结构不符均拒绝启动。MySQL DDL 不自动回滚，初始化中断遗留的表需人工核查。

项目 Code 在空间内唯一。项目记录创建者，Working 和 Revision 记录写入者，归属信息不进入导出 Schema。Agent 会话、运行、候选、模型配置及用量按空间和主体隔离，页面并发限制仍跨主体生效。重启只以原主体核对结果，不重新调用模型。

可选的 `onClose` 在 HTTP 服务关闭时释放扩展资源。路由注册之前或注册过程中就可能启动失败，宿主应为自行创建的资源提供幂等清理。扩展代码与核心同进程运行，仅加载可信模块，初始化连接仅供建表使用，业务代码使用事务回调。

## 安装与启动

从根目录用 `pnpm dev` 或 `pnpm dev:web` 启动配套宿主。独立 Web 开发前先配置[数据库](#web-server-配置)。

## API 与用法

宿主按[包入口](#包入口)启动服务，客户端通过受认证的 HTTP 访问。以修改文案为例，从[调用链](#常用调用链)追踪草稿、保存和 Apply。

[数据位置](#数据存在哪里) · [错误与重试](#错误与重试) · [验证](#修改与验证) · [集成检查](#开发宿主与模板集成)

| 宿主 | 启动入口                                                                                                     | 持久化                                                                                        |
| ---- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| 桌面 | [startServer](src/server.ts)，由 Electron [Utility Process](src/hosts/utility-process.ts) 或独立开发进程启动 | SQLite 保存项目索引、会话及 Run。本地项目文件保存 Working、Revision 和 Apply 目标。           |
| Web  | [startWebServer](src/hosts/web/web-server.ts)，开发和生产共用                                                | MySQL 保存项目、页面、Working、Revision 和 Agent 数据。项目行锁保护页面归属、版本校验和写入。 |

两端共用 [Schema 服务](src/schema/schema-service.ts) 和 [Agent 装配](src/agent/page/page-agent-runtime.ts)。项目清单通过 Shared 解析框架及物料契约，`POST /api/v1/projects/stack/get` 返回兼容性检查结果。桌面读取本地清单文件，Web 用已保存的项目配置和页面记录组装同一格式。校验与 Agent 共用 [物料目录](src/projects/shared/project-materials.ts)。

Web 的 Working 写入与 Agent 回执在同一事务中提交。运行中和重启时都可按回执确认 Run 结果。ZIP 导出在项目锁内读取同一时点的项目清单和已保存 Schema。释放锁后，Server 生成源文件、计算哈希并打包，通过 `POST /api/v1/projects/export/zip` 返回源码 ZIP。项目事务里的 Drizzle 仓储复用持有项目行锁的连接。[数据库启动模块](src/database/mysql-web.ts) 负责连接池、初始化和结构校验。部署步骤见 [App 部署说明](../app/README.md#使用本机-mysql)。

## 从哪里开始

先看对应宿主的启动入口，再从 [HTTP 路由](src/http/server.ts) 找请求落到了哪个服务。下面是改项目、草稿和 Agent 时最常用的入口。

项目服务按 [Desktop](src/projects/desktop/project-service.ts) 和 [Web](src/projects/web/web-project-service.ts) 分开。页面初始化、复制、引用检查和设置校验位于 [shared](src/projects/shared)，快照与 ZIP 生成位于 [export](src/projects/export)。

[页面助手](src/agent/page) 和 [项目助手](src/agent/project) 分别编排运行过程。模型接入、上下文组装、工具、事件、用量和持久化分别位于 `model/`、`context/`、`tools/`、`events/`、`usage/` 和 `persistence/`。

项目对话历史沿用数组响应。两个接口均需 `projectId`，可传 `limit`（1–100），省略时保留原有全量查询。

- `POST /api/v1/projects/agent/conversations/list` 按更新时间降序、对话 ID 升序返回摘要。下一页传末项的 `after: { updatedAt, id }`。
- `POST /api/v1/projects/agent/conversations/get` 还需 `conversationId`。返回最近的运行记录，按创建时间和运行 ID 升序排列。向前翻页传首项的 `before: { createdAt, runId }`。按需刷新回执时可传 `runIds`，最多 100 个，仅匹配当前项目和对话。首屏可传 `includeRunning: true`，额外返回一条在窗口外恢复执行的历史记录，翻页游标仍取常规窗口首项。

| 目录                  | 职责与入口                                                                                                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/projects/`       | [project-service.ts](src/projects/desktop/project-service.ts) 编排项目和页面用例；目录授权、Manifest、初始化和源码生成各有对应模块                                                          |
| `src/schema/`         | [schema-service.ts](src/schema/schema-service.ts) 是权威编辑管线；[project-apply-service.ts](src/schema/project-apply-service.ts) 负责显式应用和重载；两个 Store 分别管理工作副本和目标文件 |
| `src/conversations/`  | [conversation-service.ts](src/conversations/conversation-service.ts) 管理会话、消息和创建 Run 的数据库事务                                                                                  |
| `src/agent/`          | [agent-service.ts](src/agent/page/agent-service.ts) 接收运行请求；[run-executor.ts](src/agent/page/run-executor.ts) 编排模型执行；Run 服务管理状态转换；`tools/` 管理工具、权限与预算       |
| `src/diagnostics/`    | [diagnostic-service.ts](src/diagnostics/diagnostic-service.ts) 校验并清洗渲染诊断；[diagnostic-cache.ts](src/diagnostics/diagnostic-cache.ts) 只在内存保存诊断                              |
| `src/http/`           | 按 Project、Schema、Apply、Agent、Runtime 分文件注册路由，共用鉴权和响应适配                                                                                                                |
| `src/database/`       | SQLite 和 MySQL 的连接、表定义、初始化及结构校验。业务 Repository 放在各业务目录                                                                                                            |
| `src/evaluation/`     | 固定评测、模型能力探测、安全审计与发布门禁，由 [tooling.ts](src/tooling.ts) 导出                                                                                                            |
| `test/fixtures/`      | Fake Engine、确定性模型与项目夹具；通用测试工具放在 `test/helpers/`                                                                                                                         |
| `src/infrastructure/` | 业务复用的按 key 串行队列和原子文件写入；对应测试覆盖失败与恢复                                                                                                                             |
| `scripts/`            | 构建、开发监听、模板与启动集成检查                                                                                                                                                          |

项目和页面 Agent 共用 `agent_conversations` 和 `agent_messages`。会话通过 `scope` 区分项目和页面，项目会话的 `page_id` 为空。页面运行保存在 `page_agent_runs`。项目任务的步骤与页面回执保存在 `project_agent_steps`，与消息、运行状态在同一事务内提交。桌面 SQLite 使用自增整数主键关联页面 Agent 的业务表。桌面项目 Agent 的 `project_agent_runs` 使用 `(project_id, run_id)` 复合主键。运行状态写入同时核对保留记录的状态和 `updatedAt`，继续执行后的记录可据此拒绝旧结果。`projects.project_id`、`pages.page_id`、`page_agent_runs.run_id` 是独立的唯一字符串标识，供项目清单、`.origamix` 文件与外部请求使用；页面会话和消息的接口标识由整数主键编码生成，项目会话使用对应项目和主体内唯一的 `public_id`。启动从初始化 SQL 推导列和唯一索引的预期结构。SQLite、MySQL 和数据库扩展统一使用 v1。空库直接初始化，已有库的版本或结构不匹配时拒绝启动，保留原数据。

[页面工作区](src/agent/page/page-workspace.ts) 从 Run 开始时的 Working 初始化。简单修改可直接提交，复杂页面按业务模块调用 `apply_page_operations`，传当前 `workspaceVersion` 和增量操作。初始版本为 0。校验后将候选 Schema、基准哈希、变更流程 ID、累计操作数和摘要写入 `agent_page_schema`，通过 Run ID 关联归属和起始版本。可定位的错误只尝试保留一次通过完整校验的前缀，其余部分由模型根据反馈继续生成。无法定位或前缀不合法时保留上一份快照。

分批完成后用 `complete_page_run` 提交 `workspaceVersion`、`outcome: apply_changes` 和 `response`。Server 在页面锁内复核 Working 版本、哈希、物料和可执行流程，写一次 Working 并保留提交回执。成功后清理当前 Run 候选。失败或中断后在同一会话显式传入 `retryOfRunId` 可基于原候选继续。基准冲突需重新发起请求，提交结果不明时先核对回执。重启不会自动调用模型。删除项目或页面时清理所属候选。

页面 Agent 按 Run 记录逐次请求统计。Web 读取 `page_agent_runs.document` 中的 `modelTurns`，Desktop 读取 `page_agent_runs.model_turns_json`。每轮包含请求序号、绑定模型、SDK 返回的模型标识（如有）、Token 和缓存用量、估算标记、各段字节数、工具计数与耗时。字节数用于定位上下文增长，不能直接换算扣费。缺失明细不等于零消耗，旧记录不回填。项目规划和子页面沿用准入时的模型快照，不自动切换。

模型通过 `request_clarification` 提问、`finish_page_run` 回答或结束、`complete_page_run` 提交修改，均进入同一终态校验和审计。文档搜索每次 Run 最多 5 次、连续最多 3 次。重复读取相同结果会暂停探索，仍可提交或澄清。审计中的 `INVALID_TOOL_INPUT` 表示工具参数无效，`INVALID_OPERATION_BATCH` 表示操作批次校验失败。

业务目录内部保留 Service → Repository/Store 的职责边界，不再为每个技术层建立子目录。目录位置不代表允许绕过服务写入。

## 常用调用链

项目管理、项目助手和页面管理的 HTTP 入口分别在 [project-routes.ts](src/http/project-routes.ts)、[project-agent-routes.ts](src/http/project-agent-routes.ts) 和 [page-routes.ts](src/http/page-routes.ts)。项目列表由各宿主的 ProjectService 组装。删除项目时先由项目助手检查活跃任务并阻止并发删除。

### 创建页面

`src/http/page-routes.ts` → `src/projects/desktop/project-service.ts#createPage` → 初始化 Target Schema、生成页面入口、初始化 Working Schema → 更新 Manifest → 重建 SQLite 页面索引。

从 `createPageWithSchemaUnlocked` 阅读具体步骤和失败清理。Manifest 与 SQLite 不是一个跨文件事务。

### 删除页面与服务关闭

侧栏通过 `POST /api/v1/pages/delete/check`（projectId、pageId）预检，项目助手在请求确认前调用同一服务。正式删除在项目锁内重新检查。项目设置、其他页面的工作副本或最新保存版本中的跳转引用会阻止删除。桌面端还检查已应用文件。请先解除引用并保存，按需应用；待删页面须停止运行中的页面助手并保存草稿。

桌面端遇到自定义文件、改写的入口或外部 Schema 变更时拒绝删除。请先备份并移出自定义内容，核对外部变更。删除时将源码目录移入 `.origamix/page-trash/<pageId>/`，不自动清理。该目录仅保留源码，无法恢复未应用的版本、编辑历史或对话。

页面删除先校验整个源码目录链及元数据路径，再在 `.origamix/page-deletions/<pageId>.json` 记录待删除、文件已清理、删除完成三个阶段。中断后由用户显式重试删除；重新打开项目不会自动继续删除。已标记页面拒绝 Schema 访问，完成记录保留用于幂等重试，旧请求不会删除同名新页面。实现见 [project-service.ts](src/projects/desktop/project-service.ts) 和 [page-deletion-store.ts](src/projects/desktop/page-deletion-store.ts)。

两端在关闭时停止接收新请求，取消并等待活动 Agent Run，同时结束 SSE。Agent 等待上限为 10 秒，随后 HTTP 等待上限为 5 秒。完成后释放桌面 SQLite 或 Web 数据库连接，超时则保留连接以便操作收敛后重试关闭。意外异常使用通用错误；受控错误及历史失败消息在持久化或 SSE 发布前清洗密钥和本地路径，见 [safe-error.ts](src/agent/events/safe-error.ts)。

### 保存 Schema

可视化编辑通常通过 `src/http/schema-routes.ts` 的 `working-operations` 入口提交类型化 Operation List，再由 `schema/schema-service.ts#applyWorkingSchemaOperations` 在页面队列中检查 Working Version、生成并校验最终候选 Schema、原子更新 Working。元素树重挂和流程图布局均通过 typed operations 提交。

流程数据与事件绑定使用 Shared 的当前类型契约。Shared 检查图结构安全及绑定唯一性；[flow-reference-validation.ts](src/schema/validation/flow-reference-validation.ts) 检查物料目标、context.writable 可写属性、context.variables 可读业务属性、可调用方法、变量、event.payload 与显式上下文引用。Server 不编译或执行表达式/函数体，也不静态推断任意 JS 的行为。

可视化草稿允许未连接节点、空目标和未填写的函数体。Agent commit 对本次显式提交或新增绑定涉及的流程要求可执行完整性：节点可达、目标非空、函数参数有效、字面量请求地址有效，且 `result.*` 引用来自同一流程中所有路径都先经过的非开始节点。重复提交相同流程也不能跳过检查。该规则不会阻止保留其他事件的未完成草稿；提交失败不改变 Working、Revision 或目标文件。事件级 `setElementEventBinding` / `removeElementEventBinding` 仅修改指定元素事件，重新绑定不会隐式删除旧流程。

版本历史由 `POST /api/v1/pages/revisions/list` 每次返回最多 50 条元数据并提供下一页偏移量。桌面读取版本元数据文件，较早的快照可直接提供元数据。完整快照通过 `POST /api/v1/pages/revisions/schema/get` 按需读取。恢复历史将快照复制到 Working，内容与最新保存版本不同时标记为未保存；不会创建 Revision 或写入目标项目。

自动保留草稿、显式保存版本和历史恢复只更新 Working Schema / Revision，不会隐式写入真实项目的目标 Schema。

### Apply 到项目

`src/http/apply-routes.ts` → `schema/project-apply-service.ts#apply` → 在 Schema 页面队列内检查版本与目标变化 → `src/schema/target-schema-store.ts` 写目标文件 → 更新基线与应用回执。

从目标项目重载是独立的显式操作；不能将外部改动在普通编辑时自动导入。

### 跟踪一次项目助手任务

先读 [服务入口](src/agent/project/project-agent-service.ts)，再读 [执行流程](src/agent/project/project-execution.ts) 中的 `execute` 和 `executePendingSteps`。以“创建页面并生成内容”为例，创建完成后即使生成失败，已创建的页面也会保留。排查时按项目 Run、步骤、页面 Run 的顺序核对记录。

1. [启动](src/agent/project/project-start.ts) 验证项目和请求身份，保留执行权后再次检查，插入 Run 后才开始后台工作。
2. [模型规划](src/agent/project/planning/project-agent.ts) 使用[规划工具](src/agent/project/planning/planning-tools.ts) 收集回答、计划或应用配置建议。已有步骤的任务继续时跳过规划。配置建议仍需用户审阅和保存。
3. [步骤执行器](src/agent/project/steps/project-agent-tools.ts) 检查前序引用，分发创建、删除或页面委派。每步执行前后写入检查点。遇到确认、澄清或失败即停止后续步骤。
4. [页面委派](src/agent/project/steps/page-delegation.ts) 按[稳定请求标识](src/agent/project/steps/step-identity.ts) 查找已有子任务。先记录子任务回执，再等待终态。只有 [complete_page_run](src/agent/tools/complete-page-run.ts) 能提交页面 Agent 的修改。
5. [继续执行](src/agent/project/project-resume.ts) 跳过完成步骤，处理用户补充并通过[回执检查](src/agent/project/steps/project-receipts.ts) 决定是否增加尝试次数。父任务超时并不能证明子任务失败。已写入或仍运行的子任务要核对原尝试，提交结果未知时阻止重复写入。
6. [历史查询](src/agent/project/project-history.ts) 将失败的页面任务关联回项目步骤。判断保存状态要读取 Revision 证据，不能只看项目执行成功。

需要验证上述流程时，先看[混合计划、重复请求、恢复与删除确认用例](test/agent/project-agent-service.test.ts)。两种宿主共用相同的运行规则，各自的 Repository 负责条件写入。

### 页面助手的执行与恢复

[模型适配](src/agent/model/pi-agent-engine.ts) 准备每轮上下文和预算。[事件队列](src/agent/model/pi-agent-events.ts) 按顺序处理流式文本、工具事件和用量，完成前等待队列排空。[异常结算](src/agent/page/run-settlement.ts) 先读取已持久化的结果和 Working 提交证据，再决定恢复成功、保留未确认状态或报告失败。

页面对话需要定位委派来源时，[历史查询](src/agent/project/project-history.ts) 先按项目和页面读取候选运行与步骤 ID，用稳定标识匹配，再读取目标 Run 并重新核对回执。历史重试可能来自更早的尝试，不能只取最新记录。

[物料校验](src/schema/validation/material-validation.ts) 依次检查版本、元素属性、结构、语义、绑定和流程参数。[流程引用校验](src/schema/validation/flow-reference-validation.ts) 先检查可达性与上下文，再按节点类型校验目标。生成可执行流程时还要检查缺失配置，编辑中的草稿允许保留部分未填项。

### 项目接口和组件申请

项目助手只读取服务名、模块摘要和数量。页面助手通过 [项目接口工具](src/agent/tools/project-api.ts) 在当前项目快照中检索。先用 `search_project_apis` 按关键词筛选，再用 `get_project_api_contracts` 每次读取最多 10 个接口，长结果按 `nextOffset` 拼接。工具不执行请求，不返回环境地址、默认值和请求示例。缺少接口时提示用户到 API 中心审阅并确认导入。

[提交校验](src/schema/validation/schema-validation.ts) 按候选页面实际引用的 apiId 比较运行开始与提交时的请求、响应和服务策略，校验新增或修改流程的必填绑定。相关契约变化时返回 `API_CONTRACT_CHANGED`，重试从 Working 读取新契约。无关变更不会阻塞提交。API 中心仍然拦截删除已引用接口，并保留变更确认。

`generate_component_draft` 将组件需求记录为本轮的澄清结果。可选服务只接收组件描述和用于关联来源的标识。未配置服务或自动生成失败时保留需求，供用户导入或重试。等待期间释放执行权。项目委派可通过 `awaiting_component` 找回待处理的原步骤，用 `expectedPageRunId` 和稳定的 `submissionId` 继续。见[混合计划与接口变更测试](test/agent/project-agent-service.test.ts)。

### Agent Run

`POST /api/v1/agent/pages/activity` 按项目与页面读取活动 Run 身份和最新已记录的 Agent Working 版本。会话和消息继续按页面及会话归属读取。`POST /api/v1/agent/messages/list` 默认返回最近一页，可用 `beforeSequence` 向前翻页，或用 `afterSequence` 增量对账。每页最多 50 条，按消息序号升序返回，并附 `hasMore`。

`src/http/agent-routes.ts` → `agent/page/agent-service.ts#start` → 校验页面、基线与并发，由会话服务创建用户消息和 Run → `agent/page/run-executor.ts#execute` → 上下文、模型与工具执行 → 消息和 Run 状态更新。

[只读工具入口](src/agent/tools/read-only-tools.ts) 按 Run 组装页面、物料、区块和逻辑工具。它们通过 [读取上下文](src/agent/tools/read-context.ts) 校验项目、页面和 Working 版本，缓存仅在当前 Run 内复用。

项目助手的[历史查询](src/agent/project/persistence/project-agent-repository.ts)和[记录编解码](src/agent/project/persistence/project-run-codec.ts)由两个宿主共享。[SQLite](src/agent/project/persistence/sqlite-project-agent-repository.ts) 和 [MySQL](src/agent/project/persistence/mysql-project-agent-repository.ts) 分别负责事务写入。[子任务回执](src/agent/project/steps/project-receipts.ts)负责核对页面保存状态及重试条件。

Agent 仅通过终态工具 `src/agent/tools/complete-page-run.ts` 提交完整的版本化 Operation Batch，并原子更新 Working Schema，不自动创建 Revision。`src/agent/events/event-broker.ts` 为事件订阅提供通道。启动时通过 `src/agent/page/run-recovery.ts` 恢复未完成 Run 的持久化状态，不恢复模型请求。

同一页面最多一个活动 Run，全局最多四个；相同请求 ID 仍返回原 Run。项目删除／配置转换通过 [project-activity.ts](src/projects/project-activity.ts) 关闭新活动准入、等待在途 Working／Apply／Run 启动操作，再检查活动 Run；配置转换不会写入 Schema。单页并发返回 409，全局满载返回 429，不自动排队或重放。

默认预算由 [run-budget.ts](src/agent/model/run-budget.ts) 定义并随 Run 持久化；只影响新 Run，不改写已有 Run 的预算。模型每轮收到实时剩余请求次数提示，鼓励同轮批量读取无依赖的能力信息，并预留终态提交与修复轮次。读取工具仍按顺序执行，提示不绕过校验或扩大工具权限：

| 限制                            |                          默认值 |
| ------------------------------- | ------------------------------: |
| 模型请求／工具调用／修复        |                     180／480／3 |
| Run 时长                        |                          900 秒 |
| 单次输入 token 预估／输出 token |          模型窗口的 80%／96,000 |
| Run 累计输入／输出／总 token    |   6,000,000／384,000／6,384,000 |
| 操作批次／完整候选 Schema       |              768 KiB／1,536 KiB |
| 初始上下文／Schema 片段         |             40,000／20,000 字符 |
| 历史／产品文档                  | 16 条且 10,000 字符／5,000 字符 |

Desktop 与 Web 共用一套预算，不再通过环境变量选择档位或覆盖预算。单次输入按实际模型窗口的 80% 向下取整，例如 100 万窗口最多输入 80 万 Token。单次输出还受模型最大输出、剩余上下文和累计预算限制。旧 Run 保留创建时的预算快照。

`get_capability_manifests` 一次读取最多 8 个组件和 8 个流程节点的完整定义，使用与单项工具相同的精确分页协议；分页必须保持选择条件一致。纯展示请求不主动读取逻辑能力。系统规则与当前请求不再重复嵌入上下文对象，分别通过系统提示和用户消息传递；发送模型前只保留最新预检的完整参数，旧预检参数替换为操作数量，保留校验反馈。完全相同的能力清单结果引用首次返回的工具调用，不同分页和分配的元素 ID 全部保留。窗口用量达到 50% 时对其他相同读取结果也去重，达到 70% 时压缩旧的终态提交参数并提示收尾。压缩后重新估算，超过 80% 时停止发送，避免静默截断关键上下文。

`validate_page_operations` 替代完整 Schema 预检，接收本次完整 Operation List。Server 基于绑定的 Working 版本准备候选，与最终提交复用操作应用、物料校验和受影响流程可执行性检查；检查操作/候选大小但不写入候选、Revision 或 Agent 回执。版本冲突仍拒绝，预检通过不代表后续提交必然成功。预检可选，每个 Run 最多 3 次，重复失败批次复用错误。通过后立即关闭预检，返回仅本次 Run 有效的 `validationId`。提交 `complete_page_run` 时，`apply_changes` 携带 `response` 和 `validationId` 或完整 `operations`，两者互斥。服务端从内存恢复原批次，重新验证并原子提交。超时、取消、进程退出后不自动提交。

模型请求连续 180 秒没有流式事件将中止，工具执行不占用该空闲计时。每轮提示剩余时间、Token、工具与模型请求次数。项目规划最多 540 秒、18 次模型调用、单次输出 24,000 Token。每次项目执行最多 90 分钟，按顺序委托独立页面 Run。等待用户确认、澄清期间不计时，显式继续时重新计时并跳过已完成步骤。

`agent.preflight` 记录预检次数、是否通过、重复标记和错误码。`project_agent.execution` 汇总本次执行的时长、规划及已取得终态的子任务 Token，可能包含估算或复用的历史回执，不作为计费依据。

常规 Run 的模型上下文与只读工具共享同一份起始项目清单和 Working 快照。预检和最终提交继续按当前 Working 版本验证。模型根据请求语义决定是否读取页面。可以直接回答时，通过 `complete_page_run` 提交 `answer_only`。澄清选择以实际元素 ID 连同来源 Run 保存在用户消息里，随本轮请求传给模型，并参与重复请求校验。

每轮收到模型结束事件后输出 `agent.model_usage` 数值诊断日志，关联 runId 和请求序号：输入估算、供应商输入/输出（缺失时标记估算）、缓存读写 token、系统/工具定义/用户/助手/工具结果字节、耗时及重复工具请求次数。不记录业务正文、参数、哈希、凭据或供应商错误文本。重复指同一次引擎执行中工具名和参数序列化结果一致，仅作诊断，不阻止合法重试。字节分类不是分项 Token 计费；无结束事件的中断请求可能缺少逐轮记录。诊断不新增数据库表，保存期限由宿主日志管理。

每次 SDK 内部模型请求都检查包含系统指令、工具声明与压缩后消息内容的输入，排除 SDK 会话元数据（尤其是与 content 重复的工具 details）。输入按每 2 个 UTF-8 字节估算 1 token，向上取整并加 2,048 token 协议余量；这是面向中文与 JSON 的启发式估算，不是精确 tokenizer、严格上界或账单，不截断工具读取内容。输出上限传给供应商并按剩余预算、模型上下文和最大输出能力收紧；各轮 usage 累加（包括缓存输入），缺失 usage 时保守计数。供应商自动重试关闭；致命预算错误立即中止模型循环。最终 Schema 在 Working 写入前独立检查，不能用小操作绕过。固定评测的发布门槛仍独立于运行预算。

SSE 从持久化 Run 终态兜底，重启或事件淘汰后也能结束订阅。慢客户端停止实时投递并断开，由客户端重新读取持久化状态；订阅和内存通道均有数量上限。取消已结束 Run 返回其真实终态。

预览诊断绑定 Working 版本、哈希、预览实例和报告序号。旧 Working、同实例乱序报告及早于已接收实例的报告被拒绝；缓存只保存每页最新观测，最多 256 页、30 分钟，页面／项目删除时清理。Renderer 同样过滤过期 iframe 和 HTTP 响应。

事件逻辑与组件生成共用一个 Run 和一个 Operation Batch。上下文包含 Shared 节点能力摘要、当前事件/变量摘要和 [生成规则](src/agent/context/flow-guidance.ts)。摘要可能省略内容；精确读取由 [逻辑只读工具](src/agent/tools/logic-tools.ts) 提供：`get_page_logic_context` 读取绑定与变量，`get_event_flow` 按流程 ID 或元素事件读取完整流程及全部引用方，`get_flow_node_manifest` 读取节点完整参数与连接约束。这些工具固定当前 Run 的页面和起始 Working，不接受调用方传入其他页面权限。

精确读取返回 `complete: true` 和 `data`，或 `complete: false` 的 `json_text_chunk`（`offset`、`totalChars`、`nextOffset`、`json`）。大结果必须按 `nextOffset` 读取至 `null`，核对 Working 版本并按偏移拼接 JSON 后使用；不会截断函数体或丢弃深层参数。工具调用仍受 Run 预算约束，不能完整读取时应保留现有流程。共享流程仅修改一个事件时，生成规则要求复制流程并使用局部绑定。

终态校验失败向模型返回 `page_run_validation` JSON：包含基线版本、`retryable`、错误 `code/path` 和可定位的 `operationIndex`。修复须针对同一基线提交完整操作批次；执行器重新调用模型时会携带上一份有界提交。只有写入前的校验失败进入修复，版本冲突和写入结果不明确均不能自动重放。成功仅表示 Working 更新，运行时行为还需在预览中实际验证。新 Run 的 prompt 和 toolset 版本为 2，policy 版本为 1；历史 Run 保留原版本。

Agent 写入回执由现有 Working Store 管理，位于页面自己的 `.origamix/pages/<pageId>/agent-commits/` 目录。回执在 Working 替换前准备，替换后确认。Working 写入或 Run 结果持久化异常时，Server 核对 Run、页面、Operation 摘要、Working Version 与 Hash。证据不足时，工作台引导用户查看草稿并禁用直接重试，服务启动后继续核对回执。核对过程只读取已有证据。回执作为审计与恢复证据随页面长期保留，并在页面删除时随页面目录一并删除。

工具调用审计持久化在 `agent_tool_audits`，只包含工具名、阶段、耗时、安全错误码及 Operation 数量/类型/摘要，不保存工具参数、完整 Schema、凭据或模型上下文。Run 记录同时保留失败阶段和提交恢复标记；`src/tooling.ts` 提供聚合指标与结构化 Outcome 评测。`gate:agent` 使用手写固定结果检查评测规则和门槛计算，输出明确标记为 `synthetic-fixtures`；其耗时、资源数量和工具轨迹不是实际执行测量，不代表实时模型质量或运行时安全验收。空评测集不会报告成功。

真实页面质量验收使用 [Desktop 的 `evaluate:agent`](../../apps/desktop/README.md#真实-agent-页面质量验收)，经现有 Main 凭据注入、真实 Server HTTP 和工具管线执行，保留 Run、失败阶段、页面结果及截图。固定评测、模型能力探测、真实页面任务与人工视觉验收分别提供证据，不能互相替代。

### 同步调用与重复请求

`AgentService.start(request)` 是唯一运行启动入口。HTTP 立即返回 Run 标识；进程内测试可等待返回对象的 `completion`。同一请求的并发调用共享一次执行；已完成 Run 的重放返回持久化记录，不会重新路由或执行模型。

Agent SSE 通过 `Last-Event-ID` 请求头恢复订阅。Agent SSE 只发布共享协议定义的阶段进度、脱敏工具活动、Working 提交、结构化澄清与 Run 终态事件。阶段变化立即发布安全固定文案，SSE 每 15 秒发送连接保活注释。断线后的权威状态来自持久化 Run、Message 与 Working，而不是进程内事件重放。

`needs_clarification` 的候选必须存在于该 Run 基线 Working Schema。后续选择请求携带来源 Run、`clarificationId` 和 Element ID；Server 会再次核对项目、页面、会话、Working Version 与候选集合，过期或跨页面选择不会启动新 Run。

### 提交与恢复的内部边界

`schema-service.ts` 管理页面队列、校验和业务操作；`revision-commit.ts` 管理 Journal、快照提交和恢复协议；`schema-hash.ts` 提供纯哈希计算。提交和恢复只能在 Service 持有页面队列时调用。四个持久化阶段是 `prepared`、`revision`、`schema`、`receipt`。

`src/infrastructure/keyed-queue.ts` 复用串行算法，各业务保留自己的队列范围。`src/infrastructure/atomic-file.ts` 统一临时文件写入、同步、关闭、重命名和失败清理；路径授权与父目录创建仍由调用方负责。文件原子替换不等于跨文件事务。

## 数据存在哪里

| 数据                                     | 所有者                                           | 意义                                      |
| ---------------------------------------- | ------------------------------------------------ | ----------------------------------------- |
| 项目、页面索引、会话、消息、Run          | 业务 Repository + SQLite                         | 应用记录；页面清单以项目 Manifest 为准    |
| Working Schema、Revision、Journal        | `src/schema/working-schema-store.ts`             | 可编辑页面数据、历史和恢复记录            |
| `src/<pageDirectory>/<slug>/schema.json` | `src/schema/target-schema-store.ts`              | 初始化或显式 Apply 写入的运行投影         |
| `origamix.project.json`                  | `src/projects/desktop/project-manifest-store.ts` | 项目与页面注册清单，SQLite 不能反向重写它 |
| 渲染诊断                                 | `src/diagnostics/diagnostic-cache.ts`            | 进程内缓存，重启不保留                    |

## 修改与验证

在仓库根目录运行：

```sh
pnpm dev:web
# 或启动桌面宿主
pnpm dev
```

Server 单包检查（先运行 `pnpm --filter @origamix/materials... build` 准备物料声明和清单）：

```sh
pnpm --filter @origamix/server lint
pnpm --filter @origamix/server typecheck
pnpm --filter @origamix/server test
pnpm --filter @origamix/server build
```

| 修改内容          | 重点阅读与验证                                                                                                                                                                             |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 项目和页面操作    | `test/projects/project-service.test.ts`、`test/http/project-routes.test.ts` 中的项目、并发创建和失败恢复场景                                                                               |
| Schema 编辑与恢复 | `test/schema/schema-service.test.ts`，关注陈旧版本、幂等、并发与中断恢复                                                                                                                   |
| Apply 与目标路径  | `test/schema/project-apply-service.test.ts`，关注外部改动和路径逃逸                                                                                                                        |
| Agent 执行与权限  | `test/agent/run-executor.test.ts`、`test/agent/tools/*.test.ts`、`test/http/agent-server.test.ts`、`test/http/agent-schema-flow.test.ts`；运行 `pnpm --filter @origamix/server gate:agent` |
| 数据库            | `test/database/database.test.ts`；保持无外键检查                                                                                                                                           |
| 宿主生命周期      | `test/hosts/desktop-lifecycle.test.ts` 验证启动恢复、SSE 结束和关闭超时重试                                                                                                                |
| 开发与构建        | `test/tooling/server-bundle.test.ts`；运行 `pnpm --filter @origamix/server test:dev`                                                                                                       |
| 模板复制          | `test/templates/copy-template.test.ts`；运行 `pnpm --filter @origamix/server test:template`                                                                                                |

交付前从仓库根运行 `pnpm check`。Web 项目与 Agent 集成测试通过 `pnpm test:integration web` 运行，需要为 `ORIGAMIX_TEST_MYSQL_URL` 提供独立测试库。完整约束见 [AGENTS.md](AGENTS.md)。

## 自动边界检查

`pnpm --filter @origamix/server lint` 自动检查导入边界；`pnpm --filter @origamix/server test:architecture` 验证规则本身，并已通过 Server 的 `test` 接入根 `pnpm test` 和针对规则变更的提交前检查。数据库 Schema 检查和架构测试通过 `node --import tsx` 加载 TypeScript，架构测试仍使用 Node 原生 `--test`；不依赖 tsx CLI 的本地 IPC 管道。

- HTTP 和 Agent 工具不能直接导入文件系统、数据库、仓库实现或写文件辅助模块；通过服务执行写入，注入的仓库接口只提供所需读取方法。
- Working Store、Target Store、Schema 提交协议和原子文件写入只能由规则中明确指定的模块在运行时引用。
- 业务模块不能反向依赖 HTTP／启动入口；数据库和基础模块不能反向依赖业务模块。
- 运行代码不能导入测试辅助、评测、React、Electron 或其他界面包；Materials 只允许 Manifest 出口。
- `src/server.ts` 只导出 `startServer`，构建测试也会加载真实产物检查这一点。

规则实现位于 [eslint-boundaries.ts](scripts/eslint-boundaries.ts)，正反例位于 [对应测试](test/tooling/eslint-boundaries.test.ts)。它检查静态导入、重导出、字面量动态导入与直接 `require`，并拒绝被检查文件中的动态模块路径；它不能代替运行时授权与数据恢复验证。

HTTP 测试已按用途分开：`test/http/authentication.test.ts` 关注鉴权与响应；`test/http/project-routes.test.ts` 关注项目／页面 HTTP 流程；`test/http/agent-schema-flow.test.ts` 使用真实服务、存储和写工具连接完整流程，仅替换模型，验证 Agent 保存不隐式 Apply、重复请求、陈旧版本和跨项目拒绝。纯项目恢复测试放在 `test/projects/project-service.test.ts`。

## 包入口

`runtime` 导出的 `startServer` 返回 `port`、`registerGrant` 和 `close`。`web-runtime` 导出的 `startWebServer` 返回 `port` 和 `close`。`utility` 是 Electron 入口，`tooling` 提供评测和能力探测。内部模块直接导入所属业务文件，测试从 `test/fixtures/` 使用 Fake Engine。

内部接口重构时同步修改调用方，不保留旧名称别名、旧启动路径或内部实现的聚合导出。

### 从外部目标重新读取

文件项目调用 `POST /api/v1/pages/reload-from-project` 时，除项目和页面 ID 外，还须传入确认时的 `expectedWorkingVersion`、`expectedTargetHash`，分别取自 Apply 状态中的 `workingVersion` 和 `targetSchemaHash`。服务在页面写入队列内核对两者。任一不匹配返回 409，保留 Working 和版本历史。客户端刷新状态后由用户重新确认。成功响应返回已确认的 Working 状态，包含 `workingVersion` 和新检查点的 `revisionId`。

## 开发宿主与模板集成

独立启动可设置 `ORIGAMIX_SERVER_TOKEN` 后执行 `pnpm --filter @origamix/server dev`。监听地址保持 loopback，客户端同时发送 bearer token 与 `X-Origamix-Service`。开发监督器只清理自己启动的进程。

根 `pnpm test:integration template` 自动准备库与 Server 产物；包内 `test:template`、`gate:agent` 消费已构建产物，`build` 只构建 Server，不隐式重建依赖。

配置独立的 `ORIGAMIX_TEST_MYSQL_URL` 后，`test:dev` 在临时工作区验证缺少产物时的启动、源码变化后的重启和监听器清理。`test:template` 使用公开启动/HTTP 接口创建项目和页面，编辑包含按钮的 Working 草稿，重启后端确认恢复，再显式保存并 Apply，最后独立安装、类型检查和构建。它同时确认编辑和保存版本不写目标、Apply 不重写页面入口，并检查生成项目不安装编辑引擎，需要依赖缓存或 registry 网络。

设置 `ORIGAMIX_KEEP_TEMPLATE_SMOKE=1` 可保留本次新建的临时目录，结束时输出项目路径，便于后续浏览器交互验证。默认总会清理；该选项不接受或操作已有用户项目。构建通过不代表页面已经渲染，仍需在生成项目中确认实际运行结果。

模板 README 是生成项目使用说明的唯一来源，创建时只替换标题并附加项目标识。模板准备将依赖锁定为 npm 发布版本，复制白名单不允许 vendor 归档。字段形状由 Shared 校验，项目服务保留页面 ID/slug 唯一性检查；HTTP 错误统一由 Fastify 错误处理器转换。

## 宿主配置与本地 HTTP

桌面宿主用根 `pnpm dev` 启动。Web 联调运行根 `pnpm dev:web`。单独调试 API 时，先在 shell 设置 `ORIGAMIX_SERVER_TOKEN`，再运行 `pnpm --filter @origamix/server dev`；监督器准备构建并启动 worker。

| 环境变量                     | 单独 Server dev 的行为                                             |
| ---------------------------- | ------------------------------------------------------------------ |
| `ORIGAMIX_SERVER_TOKEN`      | 必填，作为 bearer token；Desktop Main 启动的后端使用宿主生成的凭据 |
| `ORIGAMIX_SERVICE_ID`        | 可选，固定服务实例标识；默认随机生成                               |
| `ORIGAMIX_LOCAL_STATE_DIR`   | 数据目录，默认仓库根 `.origamix-local/`                            |
| `ORIGAMIX_LOCAL_PROJECT_DIR` | 可选，宿主授权的项目路径                                           |
| `DEEPSEEK_API_KEY`           | 可选，Agent 与真实模型探测使用的 Key                               |

变量读取见 [dev-worker.ts](scripts/dev-worker.ts)。端口默认是 1029，可通过 `ORIGAMIX_SERVER_PORT` 覆盖。worker 输出 API 地址与服务实例标识。下面的读取示例假定 `ORIGAMIX_API_URL` 已设置为该 `/api/v1` 地址，且 `ORIGAMIX_SERVICE_ID` 与启动实例一致：

```sh
curl --fail-with-body "$ORIGAMIX_API_URL/pages/working-state/get" \
  -H "Authorization: Bearer $ORIGAMIX_SERVER_TOKEN" \
  -H "X-Origamix-Service: $ORIGAMIX_SERVICE_ID" \
  -H 'Content-Type: application/json' \
  --data '{"projectId":"project_example","pageId":"page_example"}'
```

示例 ID 需替换为已授权项目的真实 ID。目录授权由宿主 `registerGrant` 提供，HTTP 请求中的路径不能替代授权。JSON 业务接口使用 POST；健康检查和 Agent SSE 使用 GET，均通过同一认证边界。失败响应为 `{ success: false, code, data: null, message }`，`X-Request-Id` 用于关联错误，不等同于 Apply/Agent 的幂等请求身份。

常用接口入口：

| 流程                                  | 路由/契约                                                                                                                                                       |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 读取/编辑 Working、保存/恢复 Revision | [schema-routes.ts](src/http/schema-routes.ts) 与 Shared [page-api.ts](../shared/src/page/page-api.ts)                                                           |
| 检查 Apply 状态、Apply、从项目重载    | [apply-routes.ts](src/http/apply-routes.ts)                                                                                                                     |
| 创建/查询/取消 Run、会话及 SSE        | [agent-routes.ts](src/http/agent-routes.ts)、[agent-event-routes.ts](src/http/agent-event-routes.ts) 与 Shared [agent-api.ts](../shared/src/agent/agent-api.ts) |

创建页面 Agent Run 时提交顶层 `projectId` 和 `pageId`。Run、对话和 SSE 事件都使用这两个字段标识页面归属。

SSE 地址为 `/api/v1/projects/:projectId/agent/runs/:runId/events`，客户端必须发送认证头；不要把 token 放进 URL。断线后查询持久化 Run/消息和 Working，事件通道不是可恢复数据库。

## 错误与重试

| HTTP 状态      | 处理方向                                                         |
| -------------- | ---------------------------------------------------------------- |
| 400 / 422      | 检查请求形状、Operation、Schema 与物料属性；修正后再提交         |
| 401            | 确认 token 和服务实例标识；后端重启后刷新连接，不自动重放写请求  |
| 403            | 检查 Origin 和授权边界，不通过放宽校验绕过                       |
| 404            | 检查项目/页面/Run 身份和归属                                     |
| 409            | 检查 Working 版本、未保存状态或目标外部变化，先读取最新状态      |
| 500 / 连接中断 | 写入结果可能不明确，先核对持久化结果；Apply/Agent 保留原请求身份 |

具体业务错误以响应文案和拥有该规则的 Service 为准。数据库版本或结构不兼容时，启动会报错并保留原文件。

## pi 与模型适配维护

`pi-agent-core` 与 `pi-ai` 的精确版本以 [package.json](package.json) 和锁文件为准，两者同步升级。当前适配使用 `finishTurn` 在 `complete_page_run` 成功后结束正常回合；错误和取消保持 pi 的退出语义。

升级时对照 [模型注册](src/agent/model/pi-runtime.ts)、[引擎适配](src/agent/model/pi-agent-engine.ts)、[适配测试](test/agent/pi-agent-engine.test.ts) 和 [能力探测](src/evaluation/model-capability-probe.ts)，运行根四项检查及 `gate:agent`。这些确定性检查不证明真实供应商兼容性；不设置供应商专属 package script。确需排障时，先构建 Server，再配置进程环境中的 `DEEPSEEK_API_KEY` 并直接运行 `pnpm --filter @origamix/server exec tsx scripts/probe-deepseek.ts`；该工具会产生真实 API 请求，未配置 Key 时跳过，不能算探测通过。

事件生成默认预算为 24 次工具调用；系统提示包含剩余预算并要求为提交和修复保留调用。物料 Manifest 与逻辑工具共用精确分页格式，保留大小写类型和深层属性定义。工具异常保留原始文本错误内容，避免空 `details` 遮蔽修复信息。

## 契约校验与恢复

独立路由设置接口已移除。通过项目设置接口读取与保存 `routing`。Revision 列表、读取和恢复统一校验当前 Schema 版本。

页面打开时校验 Schema 版本，再初始化或读取 Working。历史快照可按原文查看，恢复时校验快照。

项目清单记录框架及 `materialSet: { id, version }`。清单丢失会阻止写入，已登记或含 `.origamix` 的目录会保留现有文件。Working、Revision 和 Apply 的未完成写入由各自服务按恢复协议处理。

`database/initialize.ts` 创建数据库结构并写入 `PRAGMA user_version = 1`。现有数据库必须匹配版本和表结构。Working 文件的格式版本为 1，`workingVersion` 随草稿更新递增。

`pnpm release:version --check` 校验首版包、Schema、物料版本和模板清单。

## 独立开发环境配置

独立 SQLite 命令 `pnpm --filter @origamix/server dev` 读取本包 `.env.local`。优先级为代码默认值 → `.env.local` → 进程环境变量，配置文件可省略。相对路径以 Server 包目录解析。Desktop 启动的 startServer 继续只消费宿主注入参数，不读取本包环境文件。

ORIGAMIX_LOCAL_STATE_DIR 控制独立开发数据目录，ORIGAMIX_LOCAL_PROJECT_DIR 指定开发授权项目，ORIGAMIX_TEMPLATE_DIR 指向已准备的模板制品。模板目录留空时使用已解析数据目录下的 `template`（默认仓库 `.origamix-local/template`），可显式指定已组装的 Desktop `dist/template` 绝对路径。

独立 SQLite 模式的 ORIGAMIX_SERVER_TOKEN、可选 ORIGAMIX_SERVICE_ID 与 DEEPSEEK_API_KEY 仍只接受进程注入，不写入环境文件。修改配置需重启；测试使用 ORIGAMIX_ENV_LOCAL=0 跳过个人文件。

模板交付使用已发布的固定 npm 依赖版本，不再携带 vendor 归档。源码更新不自动更新已有用户项目；依赖变更由项目自行维护。发布前本地归档验证不等同于 npm registry 已可安装。

后端默认监听 `127.0.0.1:1029`，可通过宿主的 `ORIGAMIX_SERVER_PORT` 配置覆盖；`0` 表示系统分配端口，供隔离检查使用。网页开发入口默认使用 `9685`，`/api/v1` 继续由开发宿主代理并注入认证信息。固定端口被占用时启动失败，不自动连接或终止占用进程。

物料协议与校验分工：Shared 检查页面结构及唯一父节点；Server 检查通用 Manifest 属性、层级和安全边界；Materials 的 React-free `antd/validation` 入口检查该物料族的字段与跨元素语义。Server 校验器单测使用固定测试清单，Materials 生成器检查真实默认值。

## 项目设置

`/projects/settings/get` 返回项目名、页面列表、shell/layout/routing 和 manifestHash；`/projects/settings/update` 在项目队列与独占租约中校验配置及页面引用，在最新清单上应用请求包含的设置字段。项目名称和布局开关可独立提交，Agent 活跃时返回可重试的业务冲突。文件项目保存设置时会在写入前复核清单，Web 在 MySQL 事务中提交。已完成的相同更新可安全重试。`shell.loginPageId` 记录登录页，导航接口返回该页面 ID。被菜单、首页、404、登录页或独立页面引用的页面需先解除关联才能删除。

模板读取项目配置并渲染应用布局。

### 页面 Agent 用量

`POST /api/v1/agent/usage/page` 返回指定项目和页面的累计用量与今日用量。`POST /api/v1/agent/usage/daily` 返回按日统计和项目、页面明细，支持 1、7、30 天以及可选的页面范围和明细日期。两者均使用请求指定的时区。历史预算估算不会进入用量总量，响应中的 `incompleteRuns` 标明记录缺失的运行数。

## 诊断日志

Desktop 和 Web 共用 Pino 结构化日志。Desktop 将 JSON Lines 写到 Electron 应用日志目录的 `server.jsonl`，单文件约 10 MiB，最多保留当前文件和四份归档，并在写入时删除七天未修改的日志文件。Web 将 JSON Lines 写到标准输出，由部署环境管理留存。默认级别为 `info`，`NODE_ENV=development` 时包含 `debug`。

- 业务 API 的 `X-Request-Id` 由 Server 生成，使用它查找 `http.request.completed`。
- 用 `agent.run.accepted` 或 `agent.run.reused` 将编号关联到 `runId`，再查模型用量、Working 提交、Run 终态和恢复事件。
- Working 提交的 `unconfirmed` 表示写入已进入提交阶段但结果未确认，应按现有 Working 和提交凭证检查。
- 日志只包含诊断元数据。页面累计用量依然来自用量仓储，写入结果依然由业务持久化确认。

## Web Server 配置

开发运行 `pnpm --filter @origamix/server dev:web`。生产先执行 `pnpm build:web`，再运行 `pnpm start:web`。两个 Server 入口均监听回环地址。开发时 App 通过 Vite 代理联调。生产时 Server 提供前端构建产物、登录会话和 API。Web 开发读取 `packages/server/.env.local`，进程环境优先。生产只读取进程环境。根 `pnpm dev:web` 自动生成代理令牌和服务标识。

| 变量                                | 用途                                                          |
| ----------------------------------- | ------------------------------------------------------------- |
| `ORIGAMIX_WEB_MYSQL_URL`            | 必填。专用 MySQL 数据库连接地址。                             |
| `ORIGAMIX_SERVER_TOKEN`             | 独立联调时设置。根开发命令自动生成。                          |
| `ORIGAMIX_SERVER_PORT`              | 开发监听端口，默认 `1029`。覆盖时 App 使用相同端口。          |
| `ORIGAMIX_SERVICE_ID`               | API 服务标识，默认 `origamix-web`，与 App 一致。              |
| `DEEPSEEK_API_KEY`                  | 可选。Web 设置尚未保存 API Key 时使用。                       |
| `ORIGAMIX_WEB_MODEL_ENCRYPTION_KEY` | 网页保存 API Key 时必填。使用 Base64 编码的 32 字节随机密钥。 |
| `ORIGAMIX_WEB_PASSWORD`             | 生产必填。浏览器登录密码，有效长度 16 至 512 字符。           |
| `ORIGAMIX_WEB_PORT`                 | 生产监听端口，默认 `9685`。                                   |
| `ORIGAMIX_WEB_ORIGIN`               | 生产浏览器访问源，默认 `http://127.0.0.1:<端口>`。            |

Web 和 Desktop 共用 `POST /api/v1/settings/model/get`、`save` 和 `test`。MySQL 分开发和生产环境，SQLite 使用 local。`model_settings` 保存当前选择，`model_provider_config` 按作用域和供应商保存凭据。Server 使用 AES-256-GCM 和随机 IV，将作用域和供应商绑定到 v1 密文。接口只返回模型和配置状态。DeepSeek 优先使用已保存的凭据。

启用网页保存前，用 `openssl rand -base64 32` 生成一次密钥，通过部署 Secret 注入 Web Server。备份或重启实例时，数据库和密钥分别保管，并继续使用同一把密钥。已经存有密文的实例需要正确的密钥才能启动。仅使用 `DEEPSEEK_API_KEY` 预配置时，可以省略加密密钥。

开发启动器按依赖顺序构建 Shared、Runtime、Materials 和 Server，成功后重启 Server 进程。根 `pnpm dev:web` 在 Server 就绪后启动独立 App 开发进程。生产 `pnpm start:web` 只运行 Server。App 单独运行的配置见 [App README](../app/README.md#浏览器开发配置)。

工作区通过 `/api/v1/projects/list` 同时获取项目、页面和可用的导航配置。Web 的页面 Agent 状态查询按项目与页面确认归属，无需获取项目写锁。

## 物料存储与交付

物料中心使用 v1 的 material_library 表。桌面端存于本地 SQLite，Web 按当前用户隔离。使用匹配当前定义的空库初始化，未提供升级脚本。物料接口统一由 /api/v1/extensions/materials/ 下的 list、publish、remove、installed、install 处理。

安装固定版本副本，materialLocks 记录物料名、版本、来源、类型及内容摘要。桌面项目每版在 src/components/origamix 保存一份 JSON，Web 项目在配置中持有副本并在导出时写入相同文件。工作台读取时检查摘要，历史版本与当前页面共用项目安装记录。移除中心条目保留已安装版本。

核心编译入口 `@origamix/server/component` 的 `buildComponent(raw)` 接收包含 manifest 和 tsx 的 JSON 字符串。源码声明 function Component，允许导入 react、react-dom 和 dayjs。返回源码及包含静态 Tailwind 样式的物料包。编译过程只转译和检查语法、依赖及物料契约，执行前仍需审查代码。

### 源码交付回归

在仓库根目录完成公共包构建后执行 `pnpm --filter @origamix/server test:delivery`。检查使用两个独立 SQLite 数据库，覆盖物料安装、未保存草稿拦截、历史版本恢复、模板完整性、项目 ZIP 导出、桌面重开和导出源码构建。临时目录在结束后移除。

默认使用模板工作区已安装的依赖进行离线构建。执行 `pnpm --filter @origamix/server test:delivery --registry` 可验证包源安装，需要对应版本的公共包已发布。该检查不启动 HTTP 服务。

### 物料副本与项目互斥

`materials/install` 接收 `{ projectId, item }`，`materials/remove` 接收 `{ item }`。传入列表中选中的完整物料包。若同名同版本已被替换，服务端返回 409，客户端应刷新列表并让用户重新选择。安装物料和删除项目与同一项目的 Project Agent 执行互斥。

## 项目资产接口

以下 POST 路由沿用现有宿主鉴权。项目归属由已授权的目录和清单或当前空间下加锁的项目记录确定。请求不接收目录路径或用户角色。

| 路径                              | 请求体                                                                                           | 响应 data                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| `/api/v1/projects/api/get`        | `{ projectId }`                                                                                  | v1 目录，未配置时 revision 为 0                                                     |
| `/api/v1/projects/api/update`     | `{ projectId, document }`                                                                        | document.projectId 必须一致，document.revision 必须是读取值。成功递增，过期返回 409 |
| `/api/v1/projects/assets/resolve` | `{ projectId, apiIds: ['detail'], materials: [{ name: 'patient-selector', version: '1.0.0' }] }` | 同项目目录修订号、命中的服务、操作和安装副本，缺失时整体失败                        |

[患者样例](test/fixtures/patients.ts)提供两个隔离的 Fetch 处理器、两套环境及详情绑定。Desktop 优先读 `.origamix/api.json`，首次可读取交付包中的 `origamix.api.json`。保存只更新内部草稿。桌面端可通过 `POST /api/v1/projects/api/apply` 按修订号应用，页面 Apply 也会同步 API 文件。应用时检查工作副本和上次目标文件摘要，检测到外部改动时停止。API 和页面分别原子写入，发生中断时请核对两份文件后重试。Web 使用独立的 `project_api` 记录，在项目锁内校验权限和修订号，随项目删除。导出在同一事务中读取目录、清单和已保存页面，释放锁后打包。未配置的项目不生成 API 文件。

新建空测试库执行 v1 初始化。已有 MySQL 表结构不一致时服务会拒绝启动，不会升级、重建或清空已有库。
