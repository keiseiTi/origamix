---
title: Template：生成项目骨架
description: Template：生成项目骨架的职责、使用与开发说明
---

# Template：生成项目骨架

## 职责

提供可独立安装、开发和部署的 React 项目骨架；创建项目时由 Server 准备和复制。

## 关键入口

`src/main.tsx` 启动 React；`src/router.ts` 按项目清单注册路由；`src/application.tsx` 解析项目布局、注入导航并同步主题；页面入口使用 Runtime 和 Materials 渲染目标 Schema。

## 协作边界

生成项目不依赖 App、Server 或 Electron。Server 模板准备步骤把工作区依赖替换为固定 npm 版本；不要直接复制原始 Template 当作已生成项目。

## 开发与验证

从仓库根目录执行：

```sh
pnpm --filter @origamix/template lint
pnpm --filter @origamix/template typecheck
pnpm --filter @origamix/template build
```

Template 没有独立 test 脚本；生成项目集成由 根 `pnpm test:integration template` 验证。

Runtime／Materials 源码变化会更新开发宿主准备的模板版本配置，不会改写已生成项目的依赖。已有项目保留创建时的依赖版本，工作台不提供依赖升级入口。

源码目录：`packages/template`。详细接口、维护规则与集成命令见[包 README](https://github.com/keiseiTi/origamix/tree/main/packages/template)。

返回[整体架构](/architecture/index)。

模板交付使用已发布的固定 npm 依赖版本，不再携带 vendor 归档。源码更新不自动更新已有用户项目；升级完成后由用户重新安装依赖。发布前本地归档验证不等同于 npm registry 已可安装。

`src/application.tsx` 根据清单中的 `shell` 和 `layout` 装配 Template 自带的应用外壳。全局布局开启时，`shell.standalonePageIds` 中的页面仍独立渲染。路由读取 `routing`，页面读取各自的目标 Schema。详见[项目布局契约](/architecture/layout)。
