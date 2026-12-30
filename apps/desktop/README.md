# @origamix/desktop

Electron 宿主，负责窗口、目录授权、safeStorage 凭据和后端进程生命周期。项目业务经 Server HTTP 执行；Desktop 不拥有项目数据库或 Schema 写入管线。

## 安装与启动

在仓库根目录安装依赖后运行 `pnpm dev`。窗口打开后选择临时目录，创建页面并验证预览。

## API 与用法

目录选择返回授权，工作台经 Preload 的命名能力访问 Main。页面业务使用 Server 的 HTTP 接口。

[命令](#命令) · [模型与本地数据](#模型与本地数据) · [打包](#windows-构建包)

## 命令

以下从仓库根目录执行：

```sh
pnpm dev
pnpm --filter @origamix/desktop lint
pnpm --filter @origamix/desktop typecheck
pnpm --filter @origamix/desktop test
pnpm build
pnpm --filter @origamix/desktop test:main
pnpm package dir
pnpm package
```

App、Editor 和 UI 修改后走 Vite HMR。仅更新 Server 时会重启后端，保留窗口和页面。改 Shared、Runtime 或 Main/Preload 可能重启整个桌面应用，未提交的编辑和正在跑的 Agent 也可能中断。完整规则见[开发与验证](../../site/docs/architecture/development.md#源码更新与自动重启)。

调试时可以在终端输入 `p` 并回车，暂停或恢复自动重启。构建失败会保留当前实例，修好后按 Enter 重试。

后端在 `127.0.0.1` 使用系统分配的端口，Renderer 开发服务默认使用 `9685`。后端重启前先关闭旧监听；每次启动仍生成新的 Token 和服务实例 ID。Main 仅向可信工作台发送 restarting/ready/unavailable 状态，工作台通过既有 getConnection 能力重新取得认证信息、恢复安全读取和 SSE；事件不携带凭据，预览 iframe 不接收该能力。旧实例的晚到响应不会确认当前写入，失败的草稿及请求身份仍保留给显式重试。配置的前端来源会同步到后端校验，支持自定义开发端口。

`pnpm test:integration dev desktop` 在临时工作区验证后端独立更新保留同一网页上下文、旧认证失效，以及依赖完整重启、暂停／恢复、构建失败保留旧实例和连接更换。`test:main` 使用真实 Main/IPC/SQLite、临时项目及替代目录选择器，需要图形会话和已构建产物。默认单测保留 IPC 授权与私有开发控制通道的失败恢复检查；`test:main` 覆盖实际预览、后端恢复、导航与桥接隔离，以及 Monaco 加载失败后用纯文本编辑并保存 Working，主题持久化和退出预览控件通过明暗主题人工交互验收。

macOS 打包后资源检查：

```sh
pnpm --filter @origamix/desktop test:resources /absolute/path/to/OrigaMix.app/Contents/Resources
```

资源检查不等同于签名安装器启动。安装包与签名范围见下文；本地构建使用显式 ad-hoc 签名，不依赖本机发行证书。维护约束见 [AGENTS.md](AGENTS.md)。

## 模型与本地数据

桌面和 Web 使用相同的服务商与模型目录，默认选择 DeepSeek 的 `deepseek-flash`。测试连接会发起一次可能计费的请求。保存后，新运行使用新选择。

Main 使用 Electron `safeStorage` 保护本机随机主密钥，通过私有初始化通道传给 Server。Server 负责加密各供应商的 API Key。系统加密不可用时不能保存新 Key。

应用数据位于 Electron 的 `app.getPath('userData')`，实际位置取决于操作系统与应用名称：

| 文件/目录                 | 内容                                                  |
| ------------------------- | ----------------------------------------------------- |
| `origamix.db`             | 项目和页面索引、会话、Agent Run、审计、模型选择与密文 |
| `model-key.bin`           | 系统加密保护的主密钥                                  |
| `user-profile.json`       | 用户资料                                              |
| 项目目录中的 `.origamix/` | Working、Revision 和恢复回执；不在桌面数据库目录内    |

备份编辑状态需要同时考虑桌面记录和项目 `.origamix/`；停用应用后再复制，避免捕获写入中的状态。启动时会校验数据库版本和表结构，请勿删除已有数据库。

后端意外退出时 Main 会重新启动它，并生成新的认证信息。Renderer 刷新连接后恢复持久化状态；无法确定结果的写请求不会自动重放。Key 无效时在设置中重新配置；加密不可用时检查系统凭据存储，而不是手工写明文 Key。

## macOS 构建包

macOS 构建面向 macOS 13+、Apple Silicon（arm64）。资源和平台选项由 [electron-builder.yml](electron-builder.yml) 管理，图标和 macOS 权限文件位于根目录 [build](../../build)。请在 macOS 上执行：

```sh
pnpm package mac
```

该命令依次运行根 lint、typecheck、test、build，再生成以下产物：

| 产物                                         | 用途                                    |
| -------------------------------------------- | --------------------------------------- |
| `release/OrigaMix-<version>-macOS-arm64.dmg` | 打开后将 OrigaMix.app 拖入 Applications |
| `release/OrigaMix-<version>-macOS-arm64.zip` | 同一应用的 ZIP 归档                     |
| `release/mac-arm64/OrigaMix.app`             | 解包的应用目录，供本地资源验证          |

在 macOS 上，`pnpm package` 默认选择 `mac`，`pnpm package dir` 生成同一 macOS arm64 解包应用目录。包内 `package:dir`、`package:mac` 只消费已构建资源，完整构建使用根命令。

本轮采用 `identity: '-'` 的本地 ad-hoc 签名、`hardenedRuntime: false` 和 `notarize: false`。该配置确保 Apple Silicon 本地试用包具有完整代码签名，但不证明开发者身份，也不是经过 Gatekeeper 公证的公开发行包；从浏览器下载或跨机器传递后，系统可能阻止打开。正式发行需要单独配置 Developer ID、启用并复核 hardened runtime／entitlements、完成公证，再验证下载、安装与首次启动；不要通过全局关闭 Gatekeeper 处理问题。

打包后核对代码签名、资源和磁盘映像：

```sh
codesign --verify --deep --strict release/mac-arm64/OrigaMix.app
pnpm --filter @origamix/desktop test:resources "$PWD/release/mac-arm64/OrigaMix.app/Contents/Resources"
hdiutil verify release/OrigaMix-1.0.0-macOS-arm64.dmg
```

版本号来自 Desktop `package.json`，命令中的 `1.0.0` 应与实际产物一致。资源检查不等同于真实安装包的 Main 启动，更不等同于 Developer ID／公证验收。SHA-256 和本轮验证范围应随构建交付记录一起保留。

## Windows 构建包

在 Windows PowerShell 中，从仓库根目录执行：

```powershell
pnpm package win
```

在 Windows 上，`pnpm package` 默认选择 `win`。命令先检查模板所需的 npm 版本，再运行工作区检查并生成未签名的 x64 NSIS 本地试用安装包。

| 产物                                               | 用途                 |
| -------------------------------------------------- | -------------------- |
| `release/OrigaMix-<version>-Windows-x64-Setup.exe` | 安装程序             |
| `release/win-unpacked/OrigaMix.exe`                | 可直接启动的解包应用 |

`pnpm package dir` 只生成解包目录。可通过以下命令验证打包资源，再启动解包应用验证工作台。

```powershell
pnpm --filter @origamix/desktop test:resources "$PWD/release/win-unpacked/resources"
```

## 启动环境配置

`pnpm dev` 使用代码内置的本机地址和资源路径。端口冲突时可通过进程环境中的 `ORIGAMIX_RENDERER_PORT` 覆盖页面端口。VS Code 的 Desktop 调试入口提供调试开关和默认端口。打包时将 Desktop 和 Web 共用的 `packages/app/dist/` 复制到 resources 下的 `app/`，模板放在 `template/`，用户数据库继续使用 Electron userData。

模板交付使用已发布的固定 npm 依赖版本，不再携带 vendor 归档。源码更新不自动更新已有用户项目；升级完成后由用户重新安装依赖。发布前本地归档验证不等同于 npm registry 已可安装。
