---
title: Materials：页面物料
description: Ant Design 物料的运行、编辑和校验入口。
---

# Materials：页面物料

## 职责

提供 Origamix 页面组件、默认值、编辑器配置和可序列化物料清单。当前物料家族为 Ant Design。

## 协作边界

App 从 `@origamix/materials/antd/editor` 加载编辑注册并注入 Editor；Runtime 与生成项目使用 `@origamix/materials/antd`；Server 读取 `@origamix/materials/antd/manifest` 和 `@origamix/materials/antd/validation`。注册键与 Schema 的 type 必须一致，改名或删除需考虑保留的页面与历史。

项目当前固定 React + Antd，物料集为 `official-antd@1.0.0`，缺失或不受支持的配置会报错，不静默回退。第二套 React 物料和 Vue 尚未接入；列、分页、选项、树、页签与表单初始值有各自的专用属性编辑器；逻辑流读取、运行时写入和事件分别按 Manifest 白名单配置。

运行、编辑、Manifest 三个入口隔离依赖。生成项目不安装 Editor；React 和 Ant Design 是运行 peer dependencies，UI 仅用于可选的编辑消费方，物料运行契约由 Runtime 提供并内联到声明。页面材料与工作台基础控件职责不同。

## 更新物料后的联动

工作区与发布包统一使用 `dist` 出口。`pnpm dev` 监听 Materials 源码，顺序构建 Materials 和消费 Manifest 的 Server，准备最新模板版本配置后，重启 Server 与 Vite，保留 Electron 窗口。工作台刷新后加载新物料，开发时无需重新打包 App；正式交付使用根 `pnpm build` 构建 App 和桌面资源。

只更新前端会使编辑配置与后端校验不一致，因此 Desktop 模式不会提前对 Materials 执行 HMR。未通过桌面开发启动器验证时，先构建 Materials，再构建 Server、Desktop 并重启宿主。已有用户项目仍使用其已安装的物料版本，不会由工作台自动更换。

自动重启的暂停方式和状态限制见[开发与验证](/architecture/development#源码更新与自动重启)。
