---
title: Template：生成项目骨架
description: 生成项目的应用壳、路由和独立构建。
---

# Template：生成项目骨架

创建项目时，Server 复制模板并把工作区依赖换成固定 npm 版本。导出的源码带有自己的 Vite、TypeScript 和 ESLint 配置，可以单独安装和构建。

| 文件                      | 用处                                 |
| ------------------------- | ------------------------------------ |
| `src/main.tsx`            | 启动 React                           |
| `src/app/router.ts`       | 注册页面、首页和 404，按路由加载页面 |
| `src/app/application.tsx` | 用 Ant Design 外壳显示菜单和当前页面 |
| `src/project/`            | 从同一份清单计算导航、路由和部署前缀 |

页面入口由 Server 初始化，后续读取各自的 `schema.json`。项目应用布局见[布局契约](/architecture/layout)，启动和部署见[运行生成项目](/start/generated-project)。

维护模板时，在仓库根目录运行 `pnpm test:integration template`，验证生成项目的独立安装、类型检查和构建。
