---
pageType: home
title: Origamix
description: 在画布上拖组件、改属性和事件，也可以让 Agent 帮你修改 React 页面。
hero:
  name: Origamix
  text: React 页面编辑器
  tagline: 通过对话或画布修改页面，预览后再把保存的版本写到项目里。
  actions:
    - theme: brand
      text: 快速开始
      link: /start/source.html
    - theme: alt
      text: 获取源码
      link: https://github.com/keiseiTi/origamix
features:
  - title: 编辑页面
    details: 让 Agent 修改页面，再通过组件与属性编辑继续调整。成功的修改自动保留为草稿。
    link: /intro/workflow
  - title: 保存和恢复版本
    details: 预览草稿，明确保存版本，再应用到项目。历史恢复不会自动覆盖真实项目。
    link: /guide/history
  - title: 运行生成项目
    details: 在授权目录中管理页面。生成项目使用自己的运行入口和依赖，可以继续开发与部署。
    link: /start/generated-project
---

## 本地启动

准备 Node.js 24.15.0 至 24.x 和 pnpm，在仓库根目录运行：

```sh
pnpm install --frozen-lockfile
pnpm dev
```

打开工作台后选择一个目录，再创建页面。如果要用 Agent，到设置里选模型并填写 API Key。

[创建第一个页面](/start/first-page) · [浏览器开发和部署](/architecture/development) · [源码分工](/architecture/index)
