---
title: 验证与发布
description: 区分仓库检查、真实宿主集成、模板安装和归档检查。
---

# 验证与发布

从仓库根目录执行 `pnpm check`。它会准备公共库、核对已提交的物料清单、执行 lint 和文档检查、类型检查、测试及桌面构建。避免与其他构建并行改写同一份产物。

| 变更范围       | 额外命令                                                               | 前提或结果                                    |
| -------------- | ---------------------------------------------------------------------- | --------------------------------------------- |
| 站点           | `pnpm site:build`                                                      | 另用 `pnpm site` 检查导航、搜索、窄屏与双主题 |
| 公开 API       | `pnpm build:libs` 后运行 `pnpm docs:check`                             | 使用实际声明核对文档导入，不执行示例业务代码  |
| 桌面窗口和预览 | `pnpm test:integration desktop`                                        | 图形会话，临时项目                            |
| Web 与 MySQL   | `pnpm test:integration web`                                            | 指定独立测试库 `ORIGAMIX_TEST_MYSQL_URL`      |
| 生成项目       | `pnpm test:integration template`                                       | 准备依赖缓存或 registry 访问                  |
| 开发重启       | `pnpm test:integration dev desktop` 或 `pnpm test:integration dev web` | 检查进程恢复和监听器清理                      |

可以用 `pnpm test:integration web template` 复用准备步骤。`pnpm gate:internal` 仅检查固定评测样本和门槛。真实模型评估需先配置桌面模型，运行 `pnpm --filter @origamix/desktop evaluate:agent` 会产生供应商费用。

## 准备发布

`pnpm release:version --check` 检查包版本及模板清单。页面格式和物料契约有各自的版本。`pnpm pack:npm` 仅创建本地归档，`pnpm release:check` 在隔离目录安装归档并验证入口。只有正式发布时才运行 `pnpm publish:npm`，它会复验并发布已有归档。生成项目依赖的版本必须可以从 registry 安装。

桌面端使用 `pnpm package dir` 检查当前平台解包目录，再按目标平台运行 `pnpm package win` 或 `pnpm package mac`。Windows x64 产出 NSIS 安装程序，macOS 13+ arm64 产出 DMG 和 ZIP。打包成功不代表完成签名和公证。
