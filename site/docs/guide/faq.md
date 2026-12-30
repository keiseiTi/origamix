---
title: 常见问题
description: 了解模型要求、浏览器使用和独立应用。
---

# 常见问题

## 在哪里查看完整菜单、跨页导航和 404？

在[生成项目](/start/generated-project)中运行 `pnpm dev`。「页面预览」用于操作当前页面草稿，「布局配置」中的「查看效果」用于核对布局示意。

## 不配置 API Key 能编辑吗？

普通可视化编辑不依赖模型调用；使用 Agent 需要有效的模型配置和凭据。

## 能在浏览器直接使用吗？

开发运行 `pnpm dev:web`。单用户部署先执行 `pnpm build:web`，再运行 `pnpm start:web`。开发启动独立的 Server 和 App 进程，生产由一个 Server 进程提供工作台和 API。Web 保存版本后可导出完整项目 ZIP。详见 [正式 Web 宿主](/architecture/development#正式-web-宿主)。

## 可以离开 Origamix 运行页面吗？

可以。生成项目自带运行入口、依赖和工具配置，安装后可独立开发和构建。参见[运行生成项目](/start/generated-project)。

## 如何提交问题？

在 [GitHub Issues](https://github.com/keiseiTi/origamix/issues) 描述代码版本、操作步骤、预期结果和实际错误。去掉 API Key、认证信息与私人项目内容。
