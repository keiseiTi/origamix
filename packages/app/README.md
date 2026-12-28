# @origamix/app

React 工作台，负责项目导航、页面编辑、Agent 会话、Apply 状态与预览展示。宿主可以部署 Vite 生成的 `dist/`，也可以通过公开入口组合工作台。内部 Store 不对外开放。

## 安装与启动

安装工作区依赖后运行 `pnpm dev`。浏览器开发按[配置说明](#浏览器开发配置)运行 `pnpm dev:web`。

## API 与用法

页面操作经 [services](src/services) 发往 Server。Editor 的变更回调、工作台的版本保存和桌面 Apply 分别对应不同操作。

[页面状态](#页面操作与状态) · [失败恢复](#失败与恢复) · [部署](#部署正式-web-宿主) · [开发与验证](#开发与验证)

每个保留的页面 Tab 持有一个 Agent Hook。页面级活动 Run 决定编辑、保存、Apply 与发送是否可用，选中会话决定消息、进度与澄清。首发创建会话后，按会话归档输入草稿。消息先读最近一页，终态或重连按序号对账，旧消息由用户继续加载。

## 外部工作台

在同一 pnpm 工作区通过 `workspace:*` 依赖 `@origamix/app`。沿用仓库的公共包准备顺序和 React、React Router 版本，确保各自只有一个运行时实例。Vite 配置使用 React、Tailwind CSS 插件和从 `@origamix/app/vite` 导入的 `previewDocument()`，桌面文件加载时设置 `base: './'`。保留 [HTML 入口](index.html) 的 `origamix-ui` 类和根节点。

预览插件启用 Vite 的 `resolve.tsconfigPaths`。宿主不要用全局 Vite alias 覆盖 `@/`。宿主直接对工作台源码做 TypeScript 检查时，将 `paths` 中的 `@/*` 映射到开源仓库的 `packages/app/src/*`，为自己的源码使用不同别名，并包含 `vite/client` 类型。

```tsx
import { OrigamixApp, type AppExtensions } from '@origamix/app';
import { Link } from 'react-router';
import { Star } from 'lucide-react';
import '@origamix/app/styles.css';

const extensions: AppExtensions = {
  slots: { sidebarNavigation: () => <Link to='/catalog'>目录</Link> },
  routes: [{ path: '/catalog', label: '目录', component: () => <p>目录内容</p> }],
  settings: [{ id: 'catalog', label: '目录', icon: Star, component: () => <p>目录设置</p> }],
};

export const Product = () => <OrigamixApp extensions={extensions} />;
```

服务和扩展在挂载时固定。也可以在 React 外调用一次 `createAppRouter(extensions, services)` 并交给 `RouterProvider`，卸载时由宿主调用 `router.dispose()`。两种入口任选其一。侧边栏还支持 `sidebarHeader` 和 `sidebarFooter`，详见[扩展类型](src/extensions.ts)。

`slots.componentRequest` 可在页面对话的有效组件申请下挂载宿主面板。读取传入的 `run.clarification.componentRequest` 获取需求和可选草稿编号，用当前空间的服务复核来源、用户权限和页面版本，成功续写后调用 `refresh()`。独立草稿可使用 `ComponentPreview`，用户打开预览后仅向隔离文档发送选中的物料，运行脚本需要另行确认。

页面路径仅接受单段静态路径，以小写字母开头，可包含数字和连字符。路径和设置 ID 分别唯一。通过 React Router 导航，进入扩展页前会等待当前编辑器提交，失败时保留工作台。扩展页面以全屏对话框呈现，关闭后回到工作台。不要用整页跳转代替应用内导航。

### 注入后端服务

`<OrigamixApp />` 使用 `defaultAppServices`，从桌面桥或同源 Web 宿主获取连接。独立宿主可以在挂载前创建服务。下例使用同源代理，鉴权由宿主处理。

```tsx
import {
  createBackendServices,
  createHttpClient,
  OrigamixApp,
  type AppServices,
} from '@origamix/app';

const client = createHttpClient({
  getConnection: async () => ({ baseUrl: '/api/v1', token: '', serviceInstanceId: '' }),
});
const services: AppServices = { backend: createBackendServices(client) };

export const Workbench = () => <OrigamixApp services={services} />;
```

扩展组件通过 `useAppServices().backend` 获取当前服务。扩展接口使用该服务的 `client.readRequest('/extensions/catalog/read', input)` 或 `client.request(path, input)`。从 `@origamix/app/http` 直接导入的 `readRequest`、`request` 始终绑定默认客户端。

每个客户端独立管理连接、状态、事件流和下载。自定义连接可提供 `onStatusChanged` 和 `onResponse`，由宿主管理登录与退出。写入结果不确定时需先核对，客户端不会自动重放写请求。宿主可通过 `workspaces.subscribe` 通知工作台重新获取空间清单。保持空间和后端对象引用不变时会保留该空间的编辑器。只传入 `backend` 时，桌面默认使用唯一本地空间，Web 默认使用自部署空间。

### 多空间工作台

宿主通过 `Workspace.permissions` 指定空间创建权限和各项目的编辑、删除权限与角色标签。只读页面仅挂载沙箱预览。权限由服务端独立校验。多人提交发生 409 冲突时保留本地草稿，用户确认后才加载服务器版本。

宿主可注入 [WorkspaceService](src/services/workspaces.ts)。下面的两个后端实例由宿主在挂载前创建，并分别绑定本地连接和指定云空间的 API。

```ts
import type { AppServices, BackendServices } from '@origamix/app';

export const createServices = (local: BackendServices, cloud: BackendServices): AppServices => ({
  backend: local,
  workspaces: {
    list: () => [
      { kind: 'local', workspaceId: 'local', name: '本地空间' },
      { kind: 'cloud', workspaceId: 'team-a', name: '研发空间' },
    ],
    backendFor: ({ kind }) => (kind === 'local' ? local : cloud),
  },
});
```

- `backendFor` 必须返回已绑定目标空间的稳定服务。宿主负责服务端授权，前端资源键只用于隔离状态。扩展组件通过 `useWorkspace()` 获取所在空间，通过 `useBackendServices()` 获取相应服务。
- `workspaceKey`、`projectKey`、`pageKey` 分别按空间类型与 ID、项目 ID、页面 ID 逐层组合。同一后端的页面 ID 必须唯一，不同空间允许重名和相同 ID。
- 多空间时可从侧栏或页签切换。切换前先提交当前编辑草稿，失败时留在原空间。每个空间的项目列表、页签、编辑器、待确认操作和 Agent 会话独立保留。窗口会话只保存导航和未发送文本，待确认写入只保存在内存中。
- 本地项目通过桌面目录授权创建和打开，支持 Apply，移除项目时保留源码目录。自部署及云端项目从后端创建，支持导出已保存的源码 ZIP，删除会移除服务端记录。桌面可打开解压目录，不自动回传本地改动。

## 代码入口

业务模块按职责放在 [features](src/features)。[项目导航](src/features/project)、[项目设置](src/features/project-settings)、[项目助手](src/features/project-agent) 和 [页面助手](src/features/page-agent) 分开维护。两类助手共用 [聊天控件](src/components/chat)。[预览面板](src/features/preview) 运行在工作台内，独立 iframe 从 [preview/main.tsx](src/preview/main.tsx) 启动。

项目助手默认显示最近 20 条对话摘要。打开「对话历史」可加载更多对话。每个对话先显示最近 20 轮，点击「加载更早的消息」可以向前翻阅。切回项目助手时，会刷新已加载记录中尚未确认保存的页面回执。

- [src/app.tsx](src/app.tsx)：工作台装配。
- [src/services](src/services)：通过 Shared 契约调用 HTTP，统一认证刷新和错误处理。
- [src/store](src/store)：窗口级导航和偏好投影；导航、页签和未发送草稿使用 `sessionStorage`。
- [页面会话](src/features/workspace/hooks/use-page-session.ts)：按项目和页面管理 Working 草稿提交、版本操作与预览刷新。
- [src/features/editor](src/features/editor)：PageEditor 装配与 Working 草稿队列；编辑实现见 [Editor](../editor/README.md)。
- [src/features/page-agent](src/features/page-agent)：选中会话、历史分页、发送、SSE 恢复与页面级 Run 状态读取。
- [src/preview](src/preview)：给 Runtime 渲染结果添加工作台反馈；引擎创建归 Runtime。
- [src/materials](src/materials)：读取 Server 解析的项目技术栈，通过固定导入表按需加载编辑/运行物料；加载失败可重试，旧页面响应不会覆盖当前注册。
- [dev-server.ts](dev-server.ts)：Vite 开发代理，通过 HTTP 连接独立 Server。

`src/` 依赖 Shared、UI、Editor、Materials、Runtime 及声明的前端依赖，不读取文件系统或导入 Server。页面会话维护 Server Working Schema 的内存投影，窗口导航只保存导航与未发送消息草稿，不能为方便同步而合并成第二个数据库。HTTP 不确定失败不能自动重放写请求。

基础控件通过 `@origamix/ui` 引用，`main.css` 显式引入公共样式；`index.html` 的 `origamix-ui` 类启用主题。App 保留主题偏好、状态色和布局，组件生成规则见 [UI README](../ui/README.md)。

### 跟踪一次项目对话

从 [useProjectAgent](src/features/project-agent/use-project-agent.ts) 进入。工作台只持有界面状态和服务端记录的投影。排查问题时，先区分“请求是否受理”“任务是否完成”和“页面是否保存”。

| 要查的问题                 | 先读哪里                                                                                                                    | 关键判断                                                                                             |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 发送后断线，能否重新发送   | [提交与重试](src/features/project-agent/session/use-project-submission.ts)                                                  | 保留原请求身份，先查询已受理的 Run。未确认前保留原消息。                                             |
| 切回对话后为什么不能发送   | [历史恢复](src/features/project-agent/session/use-project-history.ts)                                                       | 先确认当前项目的历史与活动任务，恢复失败时允许重新读取。                                             |
| 旧响应能否覆盖新状态       | [运行同步](src/features/project-agent/session/use-project-run-sync.ts)                                                      | 轮询要求更新的时间戳。操作结果允许相同时间戳。返回标签页时只刷新已加载的相关回执，跳过运行中的记录。 |
| 在页面侧重试项目步骤       | [retryDelegatedPageRun](src/hooks/project-run-action.ts)                                                                    | 重新读取父任务，核对首个未完成步骤的页面 Run，再提交继续请求。                                       |
| 项目重试成功后页面如何更新 | [页面同步](src/features/project-agent/session/use-project-pages.ts) → [页面对话](src/features/page-agent/use-agent-chat.ts) | 步骤状态或子 Run 变化会通知对应页面重新读取。通知本身不能证明草稿已写入。                            |

[设置面板](src/features/project-settings/settings-panel.tsx) 持有模式、选中页、配置建议和冲突处理状态。[设置编辑器](src/features/project-settings/settings-editor.tsx) 展示布局和字段，修改同一份配置草稿。切换对话和配置时保留编辑器。

[编辑器草稿](src/features/editor/use-working-draft.ts) 中的 `confirmedWorkingSchema` 是服务端已确认的 Working。写入结果未知时，只有下一版本与候选内容都匹配才能认定成功。普通编辑只更新 Working，用户显式保存版本时才为这些修改创建 Revision。

### 页面会话与写入

[页面会话](src/features/page-agent/use-agent-session.ts) 负责选中对话、恢复消息和校验异步请求是否仍然有效。[页面活动](src/features/page-agent/use-page-agent-activity.ts) 单独确认当前页能否编辑。项目委派的重试需要回到父步骤，不能直接重发页面消息。

[提交队列](src/features/editor/working-draft-sync.ts) 串行处理一次页面会话的写入。等待中的调用在上一次请求结束后重新检查最新草稿。结果不确定时先核对版本和内容，再决定是否继续。[版本操作](src/features/workspace/hooks/page-revision-actions.ts) 处理保存、历史恢复和撤销 Agent 修改。[交付状态](src/features/workspace/hooks/use-page-apply-state.ts) 负责 Apply、外部重新加载和状态刷新。

## 开发与验证

在仓库根目录：

```sh
pnpm dev:web
pnpm --filter @origamix/app lint
pnpm --filter @origamix/app typecheck
pnpm --filter @origamix/app test
pnpm build:web
pnpm --filter @origamix/app test:web
```

根 `pnpm dev:web` 先启动独立 Web Server，检查 API 就绪后启动 Vite。Vite 通过同源 `/api/v1` 转发请求，前端源码改动走 HMR。单独调试后端时可运行 `pnpm --filter @origamix/server dev:web`。代理只为同源浏览器请求注入认证信息，并要求 `Sec-Fetch-Site: same-origin`。`test:web` 使用 Electron 提供 Chromium 图形会话，运行临时项目验证预览隔离。

浏览器开发模式没有原生目录选择器。Desktop 通过 Shared 中的命名桥管理本机目录授权和模型凭据。修改可见界面需实际验证亮暗主题；修改开发进程管理还需 Server `test:dev`。

维护约束见 [AGENTS.md](AGENTS.md)。

## 浏览器开发配置

仅在单独启动 App 时，通过进程环境设置代理配置，与 [Web Server](../server/README.md#web-server-配置) 对应。

| 变量                    | 用途                                    |
| ----------------------- | --------------------------------------- |
| `ORIGAMIX_SERVER_TOKEN` | 必填。代理发给 Server 的 Bearer token。 |
| `ORIGAMIX_SERVER_PORT`  | Server 回环端口，默认 `1029`。          |
| `ORIGAMIX_SERVICE_ID`   | API 服务标识，默认 `origamix-web`。     |

在根目录执行 `pnpm dev:web`，根启动器使用 Server 的端口、服务 token 和服务标识配置 App 代理。分开调试时执行 `pnpm --filter @origamix/server dev:web` 和 `pnpm --filter @origamix/app dev`，并为代理配置同一套连接参数。工作台默认访问 `http://127.0.0.1:9685`。

开发和正式 Web 都可在「设置 → 模型」选择与桌面端相同的服务商和模型。为 Server 配置 `ORIGAMIX_WEB_MODEL_ENCRYPTION_KEY` 后，即可在网页填写或更新 API Key。Server 把加密后的 Key 写入 MySQL，网页只收到配置状态。保存后，新启动的 Agent Run 使用新设置。

## Web 模板交付

`pnpm --filter @origamix/server dev:web` 使用当前仓库的 Template 源码准备独立项目 ZIP。工作台同源请求 `GET /api/v1/templates/<version>/download` 可下载当前模板，响应包含 `Content-Disposition` 和 `X-Template-SHA256`。其中 `<version>` 为 Template 的 package.json 版本，其他版本返回 404。下载请求沿用开发代理的来源校验。

`pnpm build:web` 构建工作台到 Desktop 和 Web 共用的 `packages/app/dist/`，另在仓库根目录的 `dist/web-template/` 输出版本化 ZIP 和 `manifest.json`。正式 Web Server 启动时校验 ZIP，并通过同一个下载接口提供给已登录用户。解压后的模板从 npm 安装固定版本的 Origamix 依赖。对外交付前运行 `pnpm release:registry` 确认这些版本可安装。

## 部署正式 Web 宿主

从仓库根目录构建并运行。构建后由 Server 直接提供前端产物、网页登录和同源 API。连接数据库和访问密码均由 Server 配置。

```sh
pnpm build:web
pnpm start:web
```

| 变量                    | 用途                                                                                                      |
| ----------------------- | --------------------------------------------------------------------------------------------------------- |
| `ORIGAMIX_WEB_PASSWORD` | 必填。单用户实例的访问密码，有效长度至少 16 字符，上限 512 字符。                                         |
| `ORIGAMIX_WEB_PORT`     | Web 宿主在 `127.0.0.1` 上的端口，默认 `9685`。                                                            |
| `ORIGAMIX_WEB_ORIGIN`   | 浏览器实际访问的源地址，例如 `https://origamix.example.com`。默认 `http://127.0.0.1:<端口>`，供本机使用。 |

远程部署时，让 HTTPS 反向代理把站点根路径全部转发到 Web 宿主，保留公网 `Host` 和浏览器 `Origin`，关闭 SSE 响应缓冲，并把读取超时设置为高于 15 秒的事件心跳间隔。浏览器通过同一个 Server 访问页面和业务接口。生产配置在 Server 环境中设置，见 [Web Server 配置](../server/README.md#web-server-配置)。完整恢复 Web 实例时，同时需要 MySQL 备份和单独保管的模型加密密钥。

打开站点后使用访问密码登录。会话使用 HttpOnly Cookie，有效期 12 小时，重启宿主后需要重新登录。授权过期时，工作台提示在新标签页重新登录，当前页面继续保留内存中的草稿。主动退出前会保存待写入的编辑，保存失败时可以留在页面处理。

正式 Web 宿主支持单用户自托管。网页登录后可创建项目、编辑页面、预览和保存版本。Web 项目存放在 MySQL。导出 ZIP 可以独立部署或解压后在桌面继续编辑。

### 使用本机 MySQL

先在 MySQL 创建专用库（例如 `CREATE DATABASE origamix_web CHARACTER SET utf8mb4`），为 Web 服务配置有该库建表及读写权限的账号。把连接地址作为环境变量注入，地址格式为 `mysql://用户名:密码@127.0.0.1:3306/origamix_web`，特殊字符需 URL 编码。通过 Homebrew 的本机 socket 连接时，可在地址后加 `?socketPath=%2Ftmp%2Fmysql.sock`，并按实际 socket 路径调整。在 Server 环境设置连接地址后执行 `pnpm start:web`。

首次启动会在空的专用库里初始化 v1 结构。MySQL 保存模型设置、项目、页面、Working、Revision 和 Agent 数据。直接通过 Server 环境变量 `DEEPSEEK_API_KEY` 预配置也可使用

用独立测试库设置 `ORIGAMIX_TEST_MYSQL_URL`，从仓库根运行 `pnpm test:integration web`。该命令一次构建后验证开发代理与正式宿主鉴权、明暗主题下的预览隔离、草稿重启恢复、ZIP 导出与桌面 Apply，再使用确定性模型验证 Agent 版本冲突和中断恢复。

## Web 项目 ZIP 导出

为修改过的页面保存版本后，从左侧项目菜单选择「导出项目 ZIP」，再点击「下载 ZIP」。Web Server 将模板源码、项目清单及全部页面的已保存 Schema 打包为 ZIP，浏览器接收后下载。存在未保存的修改时，先按提示保存相关页面。

解压后可在独立目录安装依赖和构建，也可用桌面工作台打开。桌面首次打开某个页面时，从交付的 `schema.json` 初始化本地 Working 和 Revision。此后桌面的保存和 Apply 只影响本地项目。

## 页面操作与状态

| 操作                     | 结果                                                             |
| ------------------------ | ---------------------------------------------------------------- |
| 编辑器或 Agent 修改      | 更新并保留 Working 草稿，不创建 Revision，也不写目标项目         |
| 预览                     | 在沙箱 iframe 内渲染当前页面；不会应用到项目                     |
| 保存版本（Ctrl/Cmd + S） | 为当前 Working 创建不可变 Revision；保存相同状态不会重复创建版本 |
| 查看历史                 | 读取页面自己的版本列表和快照                                     |
| 恢复历史                 | 把历史快照读入 Working；与当前已保存版本内容不同时，草稿待保存   |
| 应用到项目               | 仅接受当前已保存且无新草稿修改的版本，更新目标 `schema.json`     |
| 重新读取项目内容         | 文件项目确认后用目标内容替换 Working，并建立检查点               |

「待应用」表示生成项目仍使用旧内容。“项目文件已变化”表示目标文件被外部修改，需要先处理冲突。“应用结果待确认”表示请求结果尚不明确，不能据此判定写入失败。

## 事件节点配置

项目配置里的「应用初始化」复用逻辑画布，支持接口请求、条件判断、自定义 JS 和应用变量写入。完成后保存项目配置。工作台配置阶段不执行流程，使用新模板生成的应用在路由启动前执行。

编辑模式的“逻辑”视图从页面事件树选择事件，再将节点拖入画布。[节点定义适配](../editor/src/flow-editor/nodes/node-catalog.ts) 直接读取 [Shared 的 flowNodeManifests](../shared/src/flow/flow-node-manifest.ts)，复用节点名称、类型、默认配置、执行状态及连线信息。条件判断使用表达式或函数；Editor 拥有各节点的配置表单，支持请求参数、多条属性/方法/变量设置、组件多选显隐、真/假条件及弹窗/抽屉操作。读取选项只来自 context.variables，写入选项只来自 context.writable，方法选项只显示公开的上下文方法。条件的右上、右下锚点分别连接真、假分支；开始节点由事件入口创建。

流程取值使用 Shared 的 HyperValue。表达式、函数和自定义 JS 通过 Runtime 在 sandbox 预览或生成页面中执行，工作台只编辑配置。逻辑修改继续沿用 Working 草稿、保存版本和应用到项目的流程。

## 失败与恢复

- 页面选择、关闭、模式切换和预览统一通过 `useWorkspacePageController` 调用，调用方不自行拼装 `transition`。新建页面后的选择复用同一入口。操作前保存当前页及目标页（同一页面只保存一次），共用并发限制和错误提示；保存失败时保留页面、模式与草稿，等待用户重试。
- 断线后点击「重试保存草稿」。工作台先读取服务器上的版本与页面内容；若上次写入已完成，会从该版本继续提交后续编辑。遇到其他窗口的修改时会保留本地草稿。选择「重试加载」并确认放弃本地修改后，可载入服务器版本。
- 应用结果不明确：通过页面状态确认结果，使用原请求身份重试；不要自动生成新请求或重复提交。
- 目标项目发生外部修改：先比较目标文件和当前草稿；“重新读取项目内容”会放弃未应用修改，操作前确认要保留哪份内容。
- Agent 断线或后端重启：界面从持久化 Run、消息和 Working 恢复；恢复状态未加载时编辑与提交可能暂时禁用，失败时使用界面重试入口。不会自动恢复模型请求。
- 预览报未知物料或渲染失败：检查 Schema 类型、物料注册和属性；渲染错误不会证明草稿已损坏，也不会写入目标项目。

这些流程的实现入口见 [页面会话](src/features/workspace/hooks/use-page-session.ts)、[版本操作](src/features/workspace/toolbar/revision-actions.tsx) 和 [历史管理](src/features/history/revision-history-dialog.tsx)。

开发 Server 准备固定 Runtime/Materials npm 版本的模板。单独启动 App 前可先启动开发 Server 或运行根 `pnpm build:libs` 准备工作区依赖。

## 开发环境配置

Web 开发的 MySQL 配置位于 Server 的 `.env.local`。根启动器向独立的 Vite 进程传入宿主类型、上游地址及开发凭据。Vite 关闭 envDir，宿主类型只用于配置开发服务器。Desktop 和 Web 共用 `packages/app/dist/`，前端通过 preload 的后端连接能力识别 Desktop。

网页开发入口默认使用 `9685`。Web Server 默认监听 `127.0.0.1:1029`，开发宿主通过同源 `/api/v1` 代理并注入认证信息。

工作台通过 `backend.onStatusChanged` 接收后端状态；App 持有并清理一个订阅，通知只更新内存连接。后端恢复后重新读取项目、Agent 状态和 Apply 状态，SSE 使用新认证重连。传输层以连接代次拒绝旧响应，重启前的连接查询也不能覆盖新缓存；不自动重放不确定的写操作，不重挂载编辑器或替换已有草稿。

## 编辑器工具栏插件

PageEditor 在 Editor 内组合 WorkspaceToolbar 和 EditorView。App 实现模式、设备宽度与历史控件，通过 Editor 命令和状态驱动交互。PageSession 持有画布宽度，并将它传给 EditorView。

编辑器保存按钮和保存快捷键使用 App 的 `saveVersion`。该动作先 flush Working，再显式创建 Revision。普通保存只推进宿主队列的版本，继续使用当前画布会话及撤销历史。只有当前模式和活动页响应保存快捷键。

PageEditor 将 React `key` 放在调用 `useEditor` 的组件上，按 Working 草稿会话创建稳定实例。它通过 `beforeViewChange` 安装视图切换前的 flush，按 Editor 发布的 `mode` 决定队列时机，并保留视图模式和宽度。Operation Batch 由 App 页面会话基于最后确认的 Working 快照生成。

## 项目设置与页面预览

在「布局配置」中用表单修改标签页草稿，点击「保存」提交 `shell`、`layout` 和 `routing`。保存失败会保留草稿。布局表单草稿随标签关闭而清除。操作步骤见[布局指南](../../site/docs/guide/layout.md)。

页面预览读取当前 Working，在独立 iframe 中运行。项目工具栏的「预览应用」在对话视图使用已保存的布局，在布局配置中使用当前表单草稿，并按需加载目标页 Working。布局效果区用于核对外壳。部署前缀、刷新和 404 回退在生成项目中验证。

### 页面 Agent 用量

聊天工具栏提供「新建对话」和「对话历史」。新建对话在发送第一条消息时保存，历史按最近活动排序，可切回旧对话继续交流。每条对话使用自己的消息上下文，同一页面的对话共享当前 Working Schema。Agent 运行或请求结果待确认时，新建对话和对话历史均不可用。

页面对话顶部显示该页累计 Token，可查看输入、输出和本页今日用量。选择「查看明细」可打开「设置 → 用量」并筛选到当前页；直接从设置进入时，默认查看工作台的全部项目。用量提供今日、近 7 天和近 30 天视图，按运行开始时间及工作台时区归日。点击趋势图中的日期或使用日期下拉列表，可查看当天的项目和页面明细。总量只包含模型已返回的用量，旧记录和统计缺失会提示。

## 预览运行诊断

在页面预览右上角点「运行诊断」，可以查看当前 Working 快照的渲染状态、近期流程和请求统计。展开一条交互查看节点 ID、耗时与 HTTP 状态，点击「定位触发元素」可返回预览中的对应元素。刷新预览会开始新的记录；面板在内存中保留近期记录。

对具有完整执行记录的失败节点点击「交给 Agent 修复」，可以使用该次交互的结构化证据发起当前页面的 Agent Run。可在 Agent 对话中查看分析与草稿修改。更新后，打开修复后的预览，用同样的输入触发交互，并确认结果符合预期。对于有副作用的业务操作，使用测试环境或模拟请求。保存版本与 Apply 仍由用户显式操作。

## 页面删除

侧栏和项目助手在确认前检查引用、未保存草稿及页面助手运行状态。桌面端还会检查源码目录和外部变更。处理冲突后可重新检查，提交时服务端会再次校验。桌面端仅在项目内的 `.origamix/page-trash/` 保留页面源码，工作台不会恢复历史版本或对话。

## 项目级运行配置

在项目对话工具栏打开「项目配置」，切换到「全局变量」「接口请求」或「身份认证」，编辑后点保存。设置随项目清单保存，Web 导出也包含这些声明。项目默认值和公共请求头会进入交付源码，不能填写真实凭证。

在逻辑编辑器的「设置全局变量」节点里选择页面或应用作用域。应用变量可以通过 `app.userInfo.name` 读取，设置元素属性时可选「跟随应用变量更新」。改名、删除或修改变量类型前，先清理工作草稿、最新保存版本和已应用页面中的引用。动态拼接的 JS 变量名只能在执行时校验。

单页预览只运行当前 Working。要验证跨页变量和认证，请从项目工具栏选择「预览应用」。对话视图使用已保存的应用配置，项目配置视图使用当前草稿。每次打开或重置都会新建独立的应用实例，执行初始化，再按登录状态决定挂载哪个页面。切换页面保留应用变量和认证状态。

「模拟登录」重启预览，在初始化完成后模拟已登录状态并写入指定的应用变量。例如已声明对象变量 `user` 时，可填 `{"user":{"name":"演示用户"}}`。模拟不生成 Token，不跳过初始化请求。重置后重新按项目配置初始化。预览的应用请求不携带浏览器 Cookie，禁止访问工作台同源地址。联调请使用允许沙箱请求的独立测试服务和绝对 HTTP(S) 基础地址，或给接口节点配置模拟响应。实际 Cookie 会话请在生成项目中验证。

项目助手生成应用配置建议后，点击「审阅应用配置」，核对后选择「采用并检查草稿」。界面重新读取当前项目版本，拒绝过期建议并保护未保存的手工修改。最后点击「保存项目配置」才会写入项目。

## 物料中心

从工作台侧栏打开「物料中心」。不进入项目也可以管理物料。支持导入物料包 JSON、独立页面 Schema 和 UMD 脚本。使用「编辑新版」修改物料包并更换版本号。内置组合模块随平台提供，无需安装。

选择可编辑的目标项目并安装，在编辑器「组合模块」中插入。展开会复制内部元素，引用会保留版本和参数，运行时为每个实例分配独立 ID。删除中心记录不会移除项目副本。需要升级时安装新版本并替换对应实例，同一页面不能引用同名物料的两个版本。

代码物料在画布上显示名称和版本，可配置属性及事件。打开独立应用预览后，先检查代码和样式，再点击「信任并运行本次预览」。授权只对当前挂载的实例生效。运行的代码可访问当前应用的数据。
