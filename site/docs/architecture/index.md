---
title: 整体架构
description: 从工作台到项目文件，主要经过 App、Editor 和 Server。生成项目使用 Runtime 和 Materials 渲染页面。
---

# 整体架构

从工作台到项目文件，主要经过 App、Editor 和 Server。生成项目使用 Runtime 和 Materials 渲染页面。

## 先看一条业务链路

- 改完页面，独立应用为什么没有变化？看[草稿、版本与交付](/architecture/working)。
- 编辑器与模型同时修改一份页面时，谁能提交？看[操作批次与并发校验](/architecture/operations)。
- 项目任务怎样调用单页工具？看[项目助手与页面助手](/architecture/agents)。
- 谁能访问目录、凭据和数据库？看[两种宿主](/architecture/hosts)。
- 请求超时后能否重试？看[持久化与恢复](/architecture/recovery)。

## 包的分工

| 包                                   | 目录                 | 职责                                 |
| ------------------------------------ | -------------------- | ------------------------------------ |
| [Desktop](/architecture/desktop)     | `apps/desktop`       | Electron 宿主、授权、凭据与生命周期  |
| [App](/architecture/app)             | `packages/app`       | React 工作台与编辑会话               |
| [Editor](/architecture/editor)       | `packages/editor`    | 画布、面板、大纲树、逻辑流与编辑事务 |
| [UI](/architecture/ui)               | `packages/ui`        | 公共基础控件、工具与主题             |
| [Server](/architecture/server)       | `packages/server`    | 本地 HTTP、项目、草稿、版本与应用    |
| [Shared](/architecture/shared)       | `packages/shared`    | 平台无关契约与校验                   |
| [Materials](/architecture/materials) | `packages/materials` | 页面物料、编辑配置与清单             |
| [Runtime](/architecture/runtime)     | `packages/runtime`   | Schema 渲染与事件执行                |
| [Template](/architecture/template)   | `packages/template`  | 独立生成项目骨架                     |

## 一次修改如何流转

App 装配 Editor、物料与 Runtime。Editor 根据画布和逻辑图快照产生修改，App 提交编辑需求或操作；Server 校验页面归属、操作和 Working 版本，原子更新草稿；App 读取结果并通过 Runtime 与 Materials 预览。显式保存创建 Revision。桌面端应用已保存版本，Web 端导出源码 ZIP。

Desktop 通过命名能力提供目录授权和模型凭据，项目业务经 HTTP 进入 Server。预览没有桌面桥或后端凭据。

## 数据归属

SQLite 由 Server 管理，保存索引、会话与 Run 等应用记录。Working 是可编辑草稿，Revision 是已保存的快照，生成项目读取目标 `schema.json`。Web 使用 MySQL 保存草稿和版本。App 的 Zustand store 保存界面状态。

更多开发入口见[开发与验证](/architecture/development)。
