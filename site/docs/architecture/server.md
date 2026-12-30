---
title: Server：本地后端
description: Desktop 和 Web 如何启动后端，以及草稿、版本和应用由谁处理。
---

# Server：本地后端

## 职责

本地 HTTP 后端拥有项目用例、Working 草稿、Revision、显式应用，以及会话与 Agent Run 的持久化。

## 协作边界

消费 Shared 协议和 Materials 的纯数据 Manifest。传输层保持轻薄，业务规则在 Service，记录与文件由 Repository / Store 管理，不加载工作台或桌面代码。

## 版本与恢复

Server 打开页面时校验 Schema 与物料契约，打开项目时校验项目清单。桌面 SQLite 和 Web MySQL 均使用 v1 结构。现有数据库的版本或结构校验失败时会拒绝启动，原数据保留。页面会话和 Run 按项目及页面归属保存。

## 项目设置

`ProjectService.getSettings` 和 `updateSettings` 管理项目清单的 `shell`、`layout`、`routing`，保存时根据当前项目清单校验页面引用。首页和 404 随布局草稿显式保存。详见[项目布局契约](/architecture/layout)。
