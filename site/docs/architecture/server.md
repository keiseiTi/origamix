---
title: Server：本地后端
description: Desktop 和 Web 如何启动后端，以及草稿、版本和应用由谁处理。
---

# Server：本地后端

## 职责

本地 HTTP 后端拥有项目用例、Working 草稿、Revision、显式应用，以及会话与 Agent Run 的持久化。

## 关键入口

桌面由 `@origamix/server/runtime` 的 `startServer` 启动，入口在 `src/server.ts`。Electron 通过 `src/hosts/utility-process.ts` 启动和管理进程。Web 开发和生产由 `@origamix/server/web-runtime` 的 `startWebServer` 启动，入口在 `src/hosts/web/web-server.ts`。两端共用监听、关闭和业务路由，并使用同一种项目清单。桌面用 SQLite 保存项目索引和会话，Working、Revision 和 Apply 目标保存在本地项目文件中。Web 用 MySQL 保存项目、页面、编辑状态和加密后的模型 API Key。解密密钥由 Web Server 的部署环境提供。

## 协作边界

消费 Shared 协议和 Materials 的纯数据 Manifest。传输层保持轻薄，业务规则在 Service，记录与文件由 Repository / Store 管理，不加载工作台或桌面代码。

## 版本与恢复

Server 打开页面时校验 Schema 与物料契约，打开项目时校验项目清单。桌面 SQLite 和 Web MySQL 均使用 v1 结构。现有数据库的版本或结构校验失败时会拒绝启动，原数据保留。页面会话和 Run 按项目及页面归属保存。

## 开发与验证

从仓库根目录执行：

```sh
pnpm --filter @origamix/materials... build
pnpm --filter @origamix/server lint
pnpm --filter @origamix/server typecheck
pnpm --filter @origamix/server test
pnpm --filter @origamix/server build
```

修改后仍需运行根目录检查，并根据变更边界补充集成验证。

源码目录：`packages/server`。详细接口、维护规则与集成命令见[包 README](https://github.com/keiseiTi/origamix/tree/main/packages/server)。

返回[整体架构](/architecture/index)。

## 项目设置

`ProjectService.getSettings` 和 `updateSettings` 管理项目清单的 `shell`、`layout`、`routing`，保存时根据当前项目清单校验页面引用。首页和 404 随布局草稿显式保存。详见[项目布局契约](/architecture/layout)。
