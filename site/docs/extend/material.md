---
title: 开发物料
description: 沿用输入框的定义、清单生成与运行注册流程。
---

# 开发物料

以给现有输入框增加可配置属性为例。从 `packages/materials/antd/input/material-config.ts` 和同目录 `index.tsx` 开始。

1. 在 `defineMaterial` 的面板中声明字段、文案和控件。确认组件实际支持该属性，避免把编辑器内部字段透传给 DOM。使用可序列化默认值。
2. 对照输入框现有的 `value`。逻辑流要读取的属性放入 `context.variables`，允许流程设置的属性放入 `context.writable`。方法和事件分别声明在 `actions` 和 `events` 中。只读配置不必全部开放。
3. 新增物料时还要确定唯一类型、接收子节点的能力、默认布局及可放置的父节点。在 `antd/editor.ts` 配置物料面板分组。根物料独立注册。
4. 从仓库根目录更新清单并构建消费方。

```sh
pnpm --filter @origamix/materials manifest:generate
pnpm check
```

检查生成差异并与定义一起提交。运行服务使用编译后的物料清单，验证时确保 Server 和工作台都已加载新产物。已有生成项目仍使用自身锁定的依赖。

## 验收

把输入框放进表单，修改属性，再切换页面回来。检查草稿是否保留，预览里的值是否正确，生成应用是否一致。对照[物料架构](/architecture/materials)检查编辑控件是否意外进入运行入口。
