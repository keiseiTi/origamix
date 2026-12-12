# Origamix React 项目模板

Origamix 生成的 React 项目可以独立开发和部署。页面读取自己的 `schema.json`，由 Runtime 和 Ant Design 物料渲染。

## 安装与启动

在生成项目的目录里执行：

```sh
pnpm install
pnpm dev
```

如果安装时遇到 `workspace:*`，检查当前目录是不是仓库里的模板源码。Origamix 生成项目时会把 Shared、Runtime 和 Materials 固定到对应的 npm 版本。

## API 与用法

| 文件                           | 改什么                         |
| ------------------------------ | ------------------------------ |
| `origamix.project.json`        | 页面清单、菜单、布局和路由     |
| `src/main.tsx`                 | React 启动入口                 |
| `src/app/`                     | 应用外壳、路由和错误页         |
| `src/project/`                 | 读取清单，供应用外壳和路由使用 |
| `src/index.css`                | 全局样式                       |
| `src/pages/<slug>/index.tsx`   | 页面组件                       |
| `src/pages/<slug>/schema.json` | Origamix 写入的页面数据        |

默认页面目录是 `src/pages/`。清单里的 `pageDirectory` 可以指定 `src/` 下的其他目录。要改公共布局代码，从 [application.tsx](src/app/application.tsx) 入手。

桌面工作台改完页面，先「保存」，再「应用到项目」。Web 项目保存后重新导出 ZIP。应用只更新页面的 `schema.json`。如果手动改了这个文件，下次应用前要处理外部变更提示。`.origamix/` 保存本机草稿和历史，部署时只发构建产物。

## 改布局和路由

从工作台的「布局配置」保存，或者编辑 `origamix.project.json`，然后重启开发服务。

- 用 `layout.enabled` 开关公共布局，用 `layout.initialVariant` 选侧边栏（`side`）、顶部（`top`）或混合（`mix`）。
- 在 `shell` 里配置菜单、首页、404 和独立页面。菜单项用 `parentId` 指定上级。Logo 可以用外链，也可以把文件放到 `public/` 后填写 `/logo.png`。
- 未指定首页时优先用 `home` 页面，否则使用第一个页面。关闭公共布局后，用第一个页面做首页，使用默认 404 和根路径 Browser 路由。
- `shell.loginPageId` 指定哪个页面是登录页。登录态和访问控制由项目代码实现。

## 构建部署

```sh
pnpm lint
pnpm typecheck
pnpm build
pnpm preview
```

把 `dist/` 部署到静态服务器。部署到子目录时，将 `routing.basePath` 设为带首尾斜线的路径，例如 `/admin/`。

| 路由模式  | 地址示例         | 服务器配置                             |
| --------- | ---------------- | -------------------------------------- |
| `browser` | `/admin/users`   | 将未知子路径回退到 `/admin/index.html` |
| `hash`    | `/admin/#/users` | 托管 `/admin/` 下的静态文件            |
