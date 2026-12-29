# Origamix

用对话和画布搭建 React 应用。比如做一个患者管理页，可以让项目助手建页，在编辑器里调整查询表单和表格，再通过逻辑流连接按钮、弹窗和接口。交付的是可独立安装、运行和部署的 React 源码。

[版本记录](CHANGELOG.md) · [快速开始](site/docs/start/first-page.md) · [患者管理实战](site/docs/tutorial/index.md) · [架构设计](site/docs/architecture/index.md) · [扩展开发](site/docs/extend/index.md) · [开发与贡献](site/docs/contribute/index.md)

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

## 按任务找代码

| 任务                       | 入口                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------------- |
| 改窗口、授权或工作台交互   | [Desktop](apps/desktop/README.md) · [App](packages/app/README.md) · [UI](packages/ui/README.md) |
| 改画布、属性面板或页面组件 | [Editor](packages/editor/README.md) · [Materials](packages/materials/README.md)                 |
| 改 Agent、草稿提交或协议   | [Server](packages/server/README.md) · [Shared](packages/shared/README.md)                       |
| 改页面执行与生成应用       | [Runtime](packages/runtime/README.md) · [Template](packages/template/README.md)                 |
| 修改使用指南与实战         | [Site](site/README.md)                                                                          |

## 提交前验证

运行 `pnpm check`，依次检查公共库、文档接口、lint、类型、测试和构建。修改站点后另跑 `pnpm site:build`。单独核对文档和已构建的公开入口可运行 `pnpm docs:check`。按变更范围选择[集成检查与发布命令](site/docs/contribute/checks.md)。

许可证为 MIT。
