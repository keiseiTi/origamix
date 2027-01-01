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

宿主按[包入口](#包入口)启动服务，客户端通过受认证的 HTTP 访问。桌面端支持将已保存的页面应用到授权目录，Web 端支持导出项目源码。

[数据位置](#数据存储) · [错误与重试](#错误与重试) · [验证](#修改与验证) · [集成检查](#开发宿主与模板集成)

| 宿主 | 启动入口                                                                                                     | 持久化                                                                                        |
| ---- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| 桌面 | [startServer](src/server.ts)，由 Electron [Utility Process](src/hosts/utility-process.ts) 或独立开发进程启动 | SQLite 保存项目索引、会话及 Run。本地项目文件保存 Working、Revision 和 Apply 目标。           |
| Web  | [startWebServer](src/hosts/web/web-server.ts)，开发和生产共用                                                | MySQL 保存项目、页面、Working、Revision 和 Agent 数据。项目行锁保护页面归属、版本校验和写入。 |

两端共用 [Schema 服务](src/schema/schema-service.ts) 和 [Agent 装配](src/agent/page/page-agent-runtime.ts)。项目清单通过 Shared 解析框架及物料契约，`POST /api/v1/projects/stack/get` 返回兼容性检查结果。桌面读取本地清单文件，Web 用已保存的项目配置和页面记录组装同一格式。校验与 Agent 共用 [物料目录](src/projects/shared/project-materials.ts)。

Web 的 Working 写入与 Agent 回执在同一事务中提交。运行中和重启时都可按回执确认 Run 结果。ZIP 导出在项目锁内读取同一时点的项目清单和已保存 Schema。释放锁后，Server 生成源文件、计算哈希并打包，通过 `POST /api/v1/projects/export/zip` 返回源码 ZIP。项目事务里的 Drizzle 仓储复用持有项目行锁的连接。[数据库启动模块](src/database/mysql-web.ts) 负责连接池、初始化和结构校验。部署步骤见 [App 部署说明](../app/README.md#使用本机-mysql)。

## 数据存储

桌面端使用 SQLite 保存索引、会话与任务，项目清单和页面文件随项目目录保存。备份时同时保留应用数据和完整项目目录。Web 端使用独立的 MySQL 库。导出的业务源码不包含工作台的对话或版本历史。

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

端口默认是 1029，可通过 `ORIGAMIX_SERVER_PORT` 覆盖。worker 输出 API 地址与服务实例标识。下面的读取示例假定 `ORIGAMIX_API_URL` 已设置为该 `/api/v1` 地址，且 `ORIGAMIX_SERVICE_ID` 与启动实例一致：

```sh
curl --fail-with-body "$ORIGAMIX_API_URL/pages/working-state/get" \
  -H "Authorization: Bearer $ORIGAMIX_SERVER_TOKEN" \
  -H "X-Origamix-Service: $ORIGAMIX_SERVICE_ID" \
  -H 'Content-Type: application/json' \
  --data '{"projectId":"project_example","pageId":"page_example"}'
```

示例 ID 需替换为已授权项目的真实 ID。目录授权由宿主 `registerGrant` 提供，HTTP 请求中的路径不能替代授权。JSON 业务接口使用 POST；健康检查和 Agent SSE 使用 GET，均通过同一认证边界。失败响应为 `{ success: false, code, data: null, message }`，`X-Request-Id` 用于关联错误，不等同于 Apply/Agent 的幂等请求身份。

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

### 物料副本与项目互斥

`materials/install` 接收 `{ projectId, item }`，`materials/remove` 接收 `{ item }`。传入列表中选中的完整物料包。若同名同版本已被替换，服务端返回 409，客户端应刷新列表并让用户重新选择。安装物料和删除项目与同一项目的 Project Agent 执行互斥。

## 项目资产接口

[中心路由](src/http/api-center-routes.ts)使用鉴权 POST。来源规范和应用副本各自检查权限。查看应用副本不要求拥有来源权限。

| 路径                              | 请求与返回                                                                                |
| --------------------------------- | ----------------------------------------------------------------------------------------- |
| `/api/v1/projects/api/installed`  | 按 `projectId` 读取当前应用快照，无记录返回空值                                           |
| `/api/v1/projects/api/references` | 按 `projectId` 和 `snapshotId` 检查页面、历史、应用初始化和认证引用                       |
| `/api/v1/api-center/preview`      | 传入 `change`。返回变更、影响和确认摘要，出现 `blocked` 时无法提交                        |
| `/api/v1/api-center/confirm`      | 提交原变更、确认摘要和 `requestId`，提交前在锁内复核权限与版本                            |
| `/api/v1/api-center/receipt`      | 写入结果不明时按原作用域和请求 ID 查询                                                    |
| `/api/v1/projects/assets/resolve` | 传入 `projectId`、`apiIds`、`materials`。返回已安装的服务、执行操作和物料，缺失时整体失败 |

[升级审阅](src/api-center/upgrade.ts)按服务副本保留共享依赖。Desktop 使用 `.origamix/api-installation.json`，Apply 分别核对页面、执行清单和离线契约文件。Web 使用专用 MySQL 中的 `api_installations`。空库按当前结构初始化，表结构不一致会拒绝启动。不会升级或清空已有库。

运行 `pnpm --filter @origamix/server exec vitest run api-upgrade.test.ts` 验证两个应用独立升级、页面历史恢复和外部文件保护。

## API 项目授权扩展

Web 宿主通过 `@origamix/server/extensions` 提供 `apiAssetPolicy`。策略收到当前身份、来源标识、创建者和事务读接口。创建时 `createdBy` 为 null。返回 null 隐藏来源，其他情况显式返回 `use`、`edit`、`manage`、`install`、`export`。带场景的导出同时要求使用权限。托管身份未配置策略时禁止访问来源。

列表仅给出可读的来源摘要和当前权限。关联和升级在确认时复核来源安装权与目标编辑权。共享写入可以在自己的事务中调用 `@origamix/server/web-runtime` 的 `lockApiProject(connection, workspaceId, apiProjectId)`，它在同一连接锁定来源，只向宿主提供创建者。先锁目标应用，再锁来源，最后锁授权记录。只涉及一侧时跳过另一侧。

Web 宿主可用 `onApiSourceChange` 在同一事务记录来源变更。源写入提供契约和场景快照，导出、安装、升级仅提供操作元数据。回调失败将回滚写入。宿主可在自己的事务内通过 [openApiSource](src/api-center/source-session.ts) 锁定来源并复核权限。仅可发布服务端生成或已验证的历史快照，不能直接传入客户端提交的文档。宿主负责将发布记录与变更放入同一事务，事务结束后不得继续使用会话。
