---
title: 当前能力与限制
description: 桌面和 Web 的使用方式、数据位置与模型配置。
---

# 当前能力与限制

- 桌面版打开本地目录，使用 SQLite 和项目文件保存编辑记录。当前从源码启动。
- Web 版使用 MySQL，支持开发模式和单用户部署。保存页面后可以导出源码 ZIP。[部署说明](/architecture/development#正式-web-宿主)
- 页面使用 React 和 Ant Design。页面预览运行草稿，完整应用菜单、路由和 404 在生成项目中检查。
- 可视化编辑可以直接使用。Agent 要在设置里配置模型和 API Key，执行时会请求外部模型服务。

模型和凭据入口见[模型配置与 AI 编辑](/guide/agent)。
