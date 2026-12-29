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

## 修改代码物料

运行项目前，请审查 `src/components/origamix/` 中的源码和依赖。构建后的应用会直接加载项目 TSX，代码拥有应用权限。同一版本在各页面共享一份组件。修改对应的 `.tsx`，保留默认导出，再执行 `pnpm build`。工作台依据锁定的 JSON 包预览，独立源码修改不会回写工作台。要让工作台使用改动，请重新编译并安装新版本。仅提供 UMD 的版本需在应用中确认运行。

## 改布局和路由

从工作台的「项目配置」保存，或者编辑 `origamix.project.json`，然后重启开发服务。

- 用 `layout.enabled` 开关公共布局，用 `layout.initialVariant` 选侧边栏（`side`）、顶部（`top`）或混合（`mix`）。
- 在 `shell` 里配置菜单、首页、404 和独立页面。菜单项用 `parentId` 指定上级。Logo 可以用外链，也可以把文件放到 `public/` 后填写 `/logo.png`。
- 未指定首页时优先用 `home` 页面，否则使用第一个页面。关闭公共布局后，用第一个页面做首页，使用默认 404 和根路径 Browser 路由。
- `shell.loginPageId` 指定哪个页面是登录页。启用认证后，登录页和首页的选择独立于布局开关。未指定首页时优先使用登录页以外的 home 页面，再回退到第一个非登录页。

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

## 应用配置

新建项目的入口在路由外创建一个 OrigamixApp 实例。`origamix.project.json` 的 `application` 保存变量声明、请求选项和身份认证规则。修改后重启开发服务。旧项目的入口源码不会被自动替换。

- `variables` 声明跨页面共享的数据。字符串默认值直接使用，数字、布尔值、对象和数组的默认值按 JSON 解析。刷新页面会恢复默认值。
- `request.baseURL` 设为 `/api` 时，节点路径 `/login` 会请求 `/api/login`。自定义 HTTP 请求只在该来源和路径范围内继承公共请求头与认证。项目接口使用各自服务的基址，只有明确选择继承认证的服务才会使用应用凭据。节点可以覆盖默认 Cookie 策略。
- `auth.rules` 使用相对于 BaseURL 的路径，可选择 HTTP 方法，支持完整路径和 `/public/**`。排除名单控制 Token 自动注入与认证失效处理。Cookie 收发由请求的 credentials 单独控制。
- 开启 `auth.enabled` 后，匿名用户只能访问登录页和 `auth.publicPageIds` 中的页面。访问其他项目页面会跳转到登录页。登录成功后，登录页自动跳转到首页。受保护请求返回配置的失效状态码或业务脚本调用 `app.auth.clear()` 时，守卫重新判断当前页面。服务端仍需校验请求权限。

### 用 onInit 恢复会话

在「项目配置 → 应用初始化」中连接开始、接口请求、条件判断和自定义 JS。请求地址、凭证策略及响应字段由项目决定。以 Cookie 会话为例：

1. 请求项目自己的会话查询接口，按需配置 Cookie 收发策略。
2. 条件节点读取 `result.请求节点ID.ok`，成功分支通过「设置全局变量」将响应中的用户信息写入已声明的应用变量。
3. 成功分支调用 `app.auth.setAuthenticated(true)`。Token 模式则通过函数参数绑定接口返回的凭证，调用 `app.auth.setToken(token)`。会话失效时让失败分支结束，保持匿名。

应用启动或刷新时先执行 `application.onInit`，完成后才创建路由。配置的失效状态码可交给条件节点处理。网络异常、其他 HTTP 错误、契约不匹配或脚本抛错时，应用清除凭证、重置变量并显示重试入口。重试会从头执行流程。没有配置初始化流程时，刷新后从匿名状态开始。

## 项目 API 环境

如项目根目录有 `origamix.api.json`，模板会在构建时读取并校验项目 ID。只有一个环境时可以省略环境变量。多个环境时，在项目根目录的 `.env.local` 填入目标环境的 ID，例如

```dotenv
VITE_ORIGAMIX_API_ENV=test
```

使用 API 中心显示的环境 ID，勿填写显示名称。更换后重启 `pnpm dev`，部署前重新运行 `pnpm build`。可用 `pnpm preview` 检查构建产物。相对服务地址由部署站点提供反向代理。接口目录和 Vite 变量会进入客户端产物，不要写入令牌、密码或私钥。

## 核对 Web 导出包

解压源码 ZIP 后查看 `origamix.delivery.json`。其中记录导出时的模板版本、页面保存版本、接口修订、物料锁定信息、依赖声明和文件 SHA-256。清单记录导出时的内容，后续手工修改或桌面应用不会更新它。首次安装后保留包管理器生成的锁文件。

导出包的 `.env.example` 列出当前引用的服务共同支持的环境。使用多个环境时，复制为 `.env.local` 并指定 `VITE_ORIGAMIX_API_ENV` 后再构建。不要将密钥写入前端环境变量。若提示服务缺少共同环境，先到 API 中心补齐地址再导出。桌面端可选择解压目录重新打开项目。
