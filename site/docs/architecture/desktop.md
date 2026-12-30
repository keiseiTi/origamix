---
title: Desktop：桌面宿主
description: Electron 窗口、目录授权和本地 Server。
---

# Desktop：桌面宿主

## 职责

Electron 提供本机能力，管理窗口、目录授权、模型凭据和本地后端生命周期。

## 协作边界

App 使用 Shared 定义的桌面桥；Desktop 通过公开入口启动 Server。项目业务与 Schema 写入属于 Server，页面预览由 App 的沙箱 iframe 承载。
