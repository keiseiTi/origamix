---
title: 开发与验证
description: 所有下列命令都从 Origamix 仓库根目录运行。
---

# 开发与验证

所有下列命令都从 Origamix 仓库根目录运行。

## 桌面与浏览器开发

```sh
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev` 先准备库、Server、Main/Preload 和固定 npm 版本的模板，再启动 Vite 与 Electron。默认前端地址为 `http://127.0.0.1:9685`；后端默认监听本机端口 1029，由 Main 向工作台提供连接。

### 源码更新与自动重启

| 修改范围                         | 开发时的处理                                                      |
| -------------------------------- | ----------------------------------------------------------------- |
| App、Editor、UI                  | Vite HMR，更新页面                                                |
| Shared、Runtime                  | 按依赖顺序构建，准备资源后自动重启桌面实例                        |
| Materials（含 antd 与 Manifest） | 构建物料和 Server、准备模板，独立重启后端并刷新 App，保留桌面窗口 |
| 仅 Server 代码／构建配置         | 构建后仅重启后端，保留桌面窗口及网页上下文                        |
| Main、Preload                    | 构建后自动重启桌面实例                                            |
| 模板、Desktop 环境文件           | 重新准备资源并自动重启桌面实例                                    |

连续保存会合并处理，构建期间的新变化排队。构建和模板资源先准备成功，再正常退出 Electron、关闭旧后端与 Vite，切换资源并启动新实例。构建失败时保留当前实例，退出超时则暂停更新，不强制杀掉桌面进程。新窗口自动获取新的后端地址、凭据和服务实例；端口不保证与上次不同。

开发终端输入 `p` 并回车可暂停／恢复自动重启；构建失败后可以修复源码触发重试，或按 Enter 重试。修改开发启动脚本或安装依赖后，需要重新运行 `pnpm dev`。

完整重启会重新创建窗口，可能中断活动 Agent、未提交编辑和聊天输入；已持久化的 Working 由原有机制恢复。仅后端更新时保留网页和本地草稿，通过受限状态通知刷新 Token／服务实例并恢复安全读取和 SSE，不自动重放写操作或继续旧模型调用。Server 的模板复制实现变化仍重新准备资源并完整重启。调试 Agent 或长时间编辑时可先暂停自动重启。此流程只在开发启动器中协调，没有新增 App 业务会话协议或公共桌面重启桥接。

Materials 更新时会构建新的编辑／运行入口和 Manifest，再构建使用 Manifest 的 Server，并准备模板 npm 版本。开发中的物料更新保留 Electron 窗口，独立重启 Server 并通过状态通知更新凭证，再重启 Vite、刷新 App 加载新物料，无需先打包 App；正式产物使用根 `pnpm build` 重新构建 App。生成项目使用创建时的固定依赖版本，见[项目与页面](/guide/projects#项目依赖)。

### 环境文件

Desktop 开发使用内置地址和资源路径。Web 开发在 `packages/server/.env.local` 设置 `ORIGAMIX_WEB_MYSQL_URL`，可参考同目录的 `.env.example`。进程环境优先，修改配置后重启开发命令。Vite 只接收自身所需的开发代理参数，模型凭据由 Server 管理。

### 浏览器开发

配置专用 MySQL 数据库后从根目录运行 `pnpm dev:web`。启动器为 Server 和 Vite 代理生成临时凭据，验证 Server 就绪后启动 Vite。Server 默认监听 `127.0.0.1:1029`，工作台默认使用 `9685`。Server 监听 Shared、Runtime、Materials 和 Server 的源码，构建成功后独立重启。

### 正式 Web 宿主

通过部署环境设置 `ORIGAMIX_WEB_PASSWORD`（16 至 512 个字符），再从仓库根目录执行：

```sh
pnpm build:web
pnpm start:web
```

默认访问地址为 `http://127.0.0.1:9685`。Server 通过 `ORIGAMIX_WEB_MYSQL_URL` 指定专用 MySQL 数据库。生产启动一个 Server 进程，直接提供前端文件、登录和业务 API。Web 项目和桌面项目独立管理，Web 导出的应用源码可以独立部署，也可解压后在桌面打开并继续编辑。需要页面 Agent 时，可在 Server 环境配置 `DEEPSEEK_API_KEY`，也可先配置 `ORIGAMIX_WEB_MODEL_ENCRYPTION_KEY`，再到「设置 → 模型」填写 API Key。远程使用时，将 `ORIGAMIX_WEB_ORIGIN` 配置为实际 HTTPS 源，并通过反向代理转发同源 API 和事件流。步骤与备份范围见 [App 部署说明](https://github.com/keiseiTi/origamix/blob/main/packages/app/README.md#部署正式-web-宿主)。

## 仓库检查

完整检查运行 `pnpm check`。需要单独排查某一步时，可使用下面的入口。

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

根 `pnpm check` 和提交前检查各校验一次已提交的物料清单，再用同一份清单执行后续构建、类型检查和测试。单独运行 Materials 构建、类型检查或测试时仍会生成清单。根 `pnpm typecheck` 会先按依赖顺序构建库；单独检查 App、Server 等消费包前，可用 `pnpm --filter @origamix/materials... build` 准备 Materials 及其上游产物。

单包 `build` 只构建本包，调用前需准备其上游产物；根命令负责依赖顺序。Desktop 的 `build` 还组装已有 Server 与模板产物，包内 `package:*` 只消费已有资源。

| 根命令                                                                | 用途                                                      |
| --------------------------------------------------------------------- | --------------------------------------------------------- |
| `pnpm build:libs`                                                     | 构建 Shared、Runtime、Materials                           |
| `pnpm build:web`                                                      | 构建库、Server、App 静态资源和模板 ZIP                    |
| `pnpm build`                                                          | 库 → Server → App → Desktop 编译与资源组装                |
| `pnpm pack:npm`                                                       | 构建 Shared、Runtime、Materials 的本地 npm 归档，不发布   |
| `pnpm package dir`                                                    | 构建 macOS arm64 应用目录                                 |
| `pnpm package`                                                        | 检查、构建并制作 macOS arm64 DMG／ZIP                     |
| `pnpm test:integration dev desktop` / `pnpm test:integration dev web` | 分别验证 Desktop 和 Web 开发热重启与进程清理              |
| `pnpm test:integration desktop`                                       | 构建并验证真实 Main、IPC、后端与预览隔离                  |
| `pnpm test:integration web`                                           | Web 鉴权、预览隔离、MySQL 草稿恢复、ZIP 导出与 Agent 恢复 |
| `pnpm test:integration template`                                      | 准备产物并验证生成项目的独立安装、类型检查与构建          |
| `pnpm gate:internal`                                                  | 固定评测数据及门槛检查，不证明真实模型质量                |

桌面集成检查需要图形会话；生成项目检查需要依赖缓存或 registry 网络。本地 macOS 构建使用 ad-hoc 签名，没有 Developer ID 签名或 Apple 公证；官网仍以源码获取和本地启动为入口，不提供安装器下载。

界面变更还应在浅色、深色及窄屏下实际操作验证，自动检查不能证明页面显示正确。

## 官网开发

```sh
pnpm site
pnpm site:build
```

官网内容位于 `site/docs/`，主题位于 `site/theme/`。

## 阅读与贡献

先阅读根 `AGENTS.md` 与要修改目录的包级指导，保持公开导入边界。业务规则放在 Server 服务，持久化放在 Repository 或文件服务；不要在 UI 或 Main 新增目标 Schema 写入路径。

[仓库 README](https://github.com/keiseiTi/origamix/blob/main/README.md) 是当前命令总览，包 README 提供详细接口与验证说明。

模板交付使用已发布的固定 npm 依赖版本，不再携带 vendor 归档。源码更新不自动更新已有用户项目；升级完成后由用户重新安装依赖。发布前本地归档验证不等同于 npm registry 已可安装。

物料的 `antd/manifest` 保持纯数据；`antd/validation` 提供不依赖 React 的物料语义检查，供 Server 和属性控件共用。字段类型、枚举及默认值从物料定义生成；Server 的通用校验测试使用固定测试清单，避免物料配置变更牵动无关用例。
