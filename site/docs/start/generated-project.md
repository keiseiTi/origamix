---
title: 运行生成项目
description: 在生成项目中运行页面、检查路由并构建部署。
---

# 运行生成项目

先对要运行的页面执行「保存」和「应用到项目」。如有布局改动，在「布局配置」中点击「保存」。在生成项目目录执行以下命令。

```sh
pnpm install
pnpm dev
```

这是生成项目的目录，不是 Origamix 源码仓库目录。打开终端输出的本地地址即可访问页面。

## 构建与部署

```sh
pnpm lint
pnpm typecheck
pnpm build
pnpm preview
```

部署产物为 `dist/`。默认使用 Browser 路由，静态服务器须将未知子路由回退到应用的 `index.html`。使用 Hash 路由时，托管应用目录即可。通过 `routing.basePath` 设置子路径，资源基路径和路由读取同一配置。

## 项目中的文件

| 路径                           | 用途                                 |
| ------------------------------ | ------------------------------------ |
| `origamix.project.json`        | 项目与页面清单                       |
| `src/pages/<slug>/index.tsx`   | 默认页面目录下的渲染入口             |
| `src/pages/<slug>/schema.json` | 已应用的页面数据                     |
| `src/app/application.tsx`      | 应用外壳、公共布局与导航             |
| `.origamix/`                   | 本地草稿、版本与恢复记录，不参与部署 |

页面目录由清单中的 `pageDirectory` 指定，默认 `pages`，实际位置在 `src/` 下。保留生成项目的依赖与构建配置，不要只复制 `src/`。

工作台中的草稿与历史仍可能有价值，清理 `.origamix/` 前先确认无需继续编辑。更多结构说明见 [Template](/architecture/template)。

## 运行带布局的应用

Template 从 `origamix.project.json` 读取 `shell`、`layout` 和 `routing`。全局布局开启时，`shell.standalonePageIds` 中的页面仍独立渲染。页面内容读取已应用的目标 Schema。

配置的首页映射到 `/`。未指定首页时优先使用 `home` 页面，否则从根路径跳转到第一个页面。未知地址保留原路径并显示指定的 404 页面或模板默认 404。修改配置后重启开发服务，生产部署重新构建。详见[布局配置](/guide/layout)。

## 核对 Web 导出包

解压源码 ZIP 后查看 `origamix.delivery.json`。其中记录导出时的模板版本、页面保存版本、接口修订、物料锁定信息、依赖声明和文件 SHA-256。清单记录导出时的内容，后续手工修改或桌面应用不会更新它。首次安装后保留包管理器生成的锁文件。

安装过接口的应用会带上 `origamix.requests.json` 和 `origamix.contracts.json`。前者只含正式环境的执行清单，后者供 Desktop 离线重开。运行产物不需要 API 中心。正式地址缺失时请先在项目接口中确认配置，避免在前端写入密钥。

在 Desktop 打开解压目录时保留两个文件。打开项目和保存版本不会改动已交付文件。明确应用页面后，再重新构建。如果文件被外部修改，先保留并核对修改内容。
