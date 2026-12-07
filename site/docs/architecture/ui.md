---
title: UI：公共基础控件
description: App、Editor 和物料属性编辑配置共用的控件、工具与主题基础。
---

# UI：公共基础控件

`packages/ui` 保存仓库共用的 shadcn/ui 控件，基于 Base UI，并提供工具与主题基础。App 和 Editor 通过声明入口复用同一份组件源码，页面 Ant Design 物料仍使用自己的控件体系。

## 接入

组件和 `cn` 从 `@origamix/ui` 导入。在 Tailwind CSS 入口添加 `@import '@origamix/ui/styles.css';`，然后给 `<html>` 加 `origamix-ui`。深色主题再加 `dark`，弹窗和下拉框也会继承配色。

App 管主题偏好，Editor 管编辑状态。两边用同一套基础控件。添加组件和 Toast 用法见 [UI README](https://github.com/keiseiTi/origamix/blob/main/packages/ui/README.md)。
