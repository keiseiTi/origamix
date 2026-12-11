# Origamix

Origamix 用来搭建 React 页面。可以让 Agent 先搭一版，再在画布上改组件、属性和事件。生成的项目可以独立运行和部署。

## 选择运行方式

在仓库根目录使用 Node.js 24.15.0 至 24.x 和 pnpm 10，先执行 `pnpm install --frozen-lockfile`。只做可视化编辑时可以跳过模型配置。

| 使用场景         | 启动方式                                                     | 项目内容如何交付                   |
| ---------------- | ------------------------------------------------------------ | ---------------------------------- |
| 桌面编辑本机项目 | `pnpm dev`，在工作台选择目录                                 | 保存页面版本后，点击「应用到项目」 |
| 浏览器开发       | 配置 MySQL 后执行 `pnpm dev:web`                             | 保存版本后导出 ZIP                 |
| 单用户自托管 Web | 先执行 `pnpm build:web`，再通过 `pnpm start:web` 启动 Server | 保存版本后导出 ZIP                 |

桌面与 Web 开发默认使用前端端口 9685，请分别启动。桌面以本地目录和 SQLite 保存编辑状态，Web 使用 MySQL。Web 项目 ZIP 可以独立部署，也可以解压后在桌面打开继续编辑。两端各自保存草稿、版本历史、会话和回执。生产配置见 [App 部署说明](packages/app/README.md#部署正式-web-宿主)。

日常构建运行 `pnpm build`，提交前运行 `pnpm check`。

## 首次使用

1. 用 `pnpm dev` 启动桌面应用，需要使用 Agent 时，在设置中配置 DeepSeek API Key 和模型。
2. 选择项目目录；已有清单时打开项目，没有清单时按提示填写初始化信息，再创建或打开页面。
3. 在编辑器中修改页面，或让 Agent 修改当前页面；成功的修改自动保留为 Working 草稿。
   画布修改尚未确认写入时，刷新或关闭工作台会提示确认。打开其他本机项目时，工作台保留已打开的标签和对话输入。
4. 预览当前草稿，确认后点击「保存」创建 Revision，再点击“应用到项目”更新生成项目的 `schema.json`。
5. 在生成项目目录运行 `pnpm install`、`pnpm dev`；部署说明见生成项目的 README。

浏览器部署见 [App README](packages/app/README.md#部署正式-web-宿主)，桌面数据和打包见 [Desktop README](apps/desktop/README.md)。

## 包与接口

想看一次编辑如何从工作台写到项目文件，先读[整体架构](site/docs/architecture/index.md)。当前页面使用 React 和 Ant Design 物料。

| 包                                        | 唯一职责                                         | 对外接口                              |
| ----------------------------------------- | ------------------------------------------------ | ------------------------------------- |
| [Desktop](apps/desktop/README.md)         | 本机能力、窗口、凭据、Server 生命周期及应用组装  | 命名 IPC 桥与桌面程序                 |
| [App](packages/app/README.md)             | 工作台交互、HTTP 客户端和窗口内状态              | Renderer 构建产物                     |
| [UI](packages/ui/README.md)               | 共用基础控件、工具与主题基础                     | 根入口、`styles.css`                  |
| [Editor](packages/editor/README.md)       | 画布、FlowEditor、通用编辑组件与契约             | 根入口、`styles.css`                  |
| [Server](packages/server/README.md)       | 业务用例、授权项目文件、桌面 SQLite 和 Web MySQL | HTTP；宿主启动、模板及工具出口        |
| [Shared](packages/shared/README.md)       | 平台无关契约和纯校验                             | 单一根入口                            |
| [Materials](packages/materials/README.md) | 页面物料、编辑器配置和物料清单                   | 运行注册表、编辑分组、纯数据 Manifest |
| [Runtime](packages/runtime/README.md)     | 传入 Schema 的独立渲染                           | `@origamix/runtime`                   |
| [Template](packages/template/README.md)   | 可独立安装部署的项目骨架                         | 可复制的源码与配置                    |

自动保留草稿、保存版本和历史恢复只修改 Working Schema / Revision；文件项目使用 `src/<pageDirectory>/<slug>/schema.json`（清单中 `pageDirectory` 默认为 `pages`），该文件只在初始化或显式“应用到项目”时写入。窗口导航、草稿与选项是 App 的投影，不能成为第二份权威页面数据。

包内使用方法放在各自 README；维护约束放在对应 `AGENTS.md`。

## 验证与产物

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

根 lint 包含跨包接口规则，根 typecheck 会先构建库的公共声明再检查各包，根 test 包含规则回归及各包测试。集成检查按变更边界运行，见包 README；Template 的独立安装构建由 Server `test:template` 验证，根 test 不替代它。

核心链路与独立项目验证方式见 [Server 集成说明](packages/server/README.md#开发宿主与模板集成)，真实桌面运行检查见 [Desktop README](apps/desktop/README.md)。

| 命令                 | 产物/用途                                                              |
| -------------------- | ---------------------------------------------------------------------- |
| `pnpm build:libs`    | Shared、Runtime、Materials 必需构建产物                                |
| `pnpm build:web`     | Web 宿主所需的后端、工作台静态资源和版本化项目模板 ZIP                 |
| `pnpm build`         | 库 → Server → App → Desktop 编译和资源组装，不制作安装包               |
| `pnpm package dir`   | 构建并生成当前平台的解包应用目录                                       |
| `pnpm package`       | 四项检查后打包，Windows 生成 x64 安装程序，macOS 生成 arm64 DMG 和 ZIP |
| `pnpm pack:npm`      | 库构建与本地 npm tarball，不发布到 registry                            |
| `pnpm gate:internal` | 固定评测数据与门槛计算检查，不证明真实模型质量                         |

包内 `build` 只构建本包，所需上游产物须先准备；根命令负责依赖顺序，避免重复构建。Desktop 的 `build` 还组装已构建的 Server 和模板资源，包内 `package:*` 只消费这些产物。Shared、Runtime 在工作区与发布包统一使用 dist 出口；Materials 始终使用 dist；Editor、UI 保持私有源码出口以支持 HMR。

### 集成检查

| 命令                                                                  | 验证范围                                                                       |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `pnpm check`                                                          | Lint、类型、核心流程测试与桌面构建                                             |
| `pnpm test:integration desktop`                                       | 真实 Electron、目录授权、后端恢复、明暗主题预览及 Monaco 降级后的 Working 保存 |
| `pnpm test:integration web`                                           | Web 鉴权、预览隔离、MySQL 草稿恢复、ZIP 导出与 Agent 恢复                      |
| `pnpm test:integration template`                                      | 桌面生成项目的独立安装、类型检查与 Browser／Hash 构建                          |
| `pnpm test:integration dev desktop` / `pnpm test:integration dev web` | 分别验证 Desktop 和 Web 开发热重启与进程清理                                   |
| `pnpm release:check`                                                  | 安装实际 npm 归档并加载公开入口                                                |
| `pnpm site:build`                                                     | 构建中文站点                                                                   |

需要同时验收 Web ZIP 和生成模板时，运行 `pnpm test:integration web template`。同一次执行共用构建产物和临时 npm 归档。

Web 与 Server 开发集成使用 `ORIGAMIX_TEST_MYSQL_URL` 指定的独立测试库。Electron 和 Chromium 检查需要图形会话。独立安装与归档检查需要 npm registry 或相应缓存。

桌面本地试用包支持 Windows x64 和 macOS 13+ Apple Silicon（arm64）。在 Windows 上运行 `pnpm package win` 生成 `release/OrigaMix-<version>-Windows-x64-Setup.exe`。在 macOS 上运行 `pnpm package mac` 生成 DMG 和 ZIP。产物路径和验证命令见 [Desktop README](apps/desktop/README.md#windows-构建包)。

真实页面质量验收见 [Desktop 的验收说明](apps/desktop/README.md#真实-agent-页面质量验收)：先构建并在桌面设置配置模型，再运行 `pnpm --filter @origamix/desktop evaluate:agent`。该命令会调用真实模型并产生费用，使用临时项目，记录实际预览、恢复、保存／Apply 和独立运行结果。

Lefthook 对暂存文件格式化和 lint；TypeScript 变更触发类型与测试，边界规则变更验证规则及仓库 lint。用 `pnpm hooks:install` 安装、`pnpm exec lefthook run pre-commit` 手动执行。完整仓库检查仍是交付依据。

### 统一发布版本

首版自有包、页面 Schema 和物料契约均为 `1.0.0`。`pnpm release:version --check` 校验包版本和模板清单。页面打开时校验当前格式。见 [Server README](packages/server/README.md#契约校验与恢复)。

## 开发环境文件

Desktop 启动无需环境文件。Web 开发只需在 `packages/server/.env.local` 设置 `ORIGAMIX_WEB_MYSQL_URL`，启动器会生成 Server 和 Vite 代理共用的开发凭据。生产 Web 通过部署进程环境提供 MySQL 连接、登录密码和所需的模型加密密钥。

根 `scripts/` 编排 Web 启动与构建、全量与提交前检查、集成测试、桌面打包和 npm 发布，各包命令执行对应任务。公开 npm 包、私有工作台产物与发布流程见[包依赖与交付产物](site/docs/architecture/development.md)。`pnpm release:check` 在隔离目录安装实际归档并加载公开入口。`pnpm publish:npm` 复验并发布 `pnpm release:check` 已生成的归档。模板使用的版本必须先在 npm 可安装。

### 一次运行完整仓库检查

运行 `pnpm check` 可按顺序校验已提交的物料 Manifest，准备公共库，并完成 lint、类型检查、测试和应用构建。单独运行 `typecheck`、`test`、`build` 时也会准备依赖，避免并行运行这些命令。站点另外运行 `pnpm site:build`。

修改物料配置后执行 `pnpm --filter @origamix/materials manifest:generate` 并提交生成的清单。公开包名单与归档目录见 [发布工具](scripts/public-packages.ts)。开发重启、构建产物和集成检查见[开发与验证](site/docs/architecture/development.md)。

## 项目配置与布局

在项目菜单的「编辑」中启用应用布局，再打开「布局配置」。表单和 AI 助手编辑同一份草稿，点击「保存」后才更新项目设置。桌面写入 `origamix.project.json`，Web 写入 MySQL。

布局效果用来核对外壳和菜单，页面预览用来操作当前草稿。完整的首页、路由和 404 在生成项目中检查。具体步骤见[布局指南](site/docs/guide/layout.md)。
