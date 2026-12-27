# @origamix/runtime

App 预览和生成项目用同一个 Runtime 渲染页面。调用方传入页面 Schema 和要用的物料。

## 安装与启动

React 19 应用通过 `pnpm add @origamix/runtime` 安装。使用官方物料还需要与项目匹配的 Materials 及其 peer 依赖。

## API 与用法

用 `OrigamixPage` 渲染 Schema。页面业务状态属于本次运行会话，切换 React key 会创建新会话。

[接口](#接口) · [完整渲染示例](#完整渲染示例) · [事件逻辑](#事件逻辑) · [验证](#验证与构建)

## 代码结构

```text
src/
  index.ts             公共入口
  core/                框架无关的运行逻辑
    app/               应用实例、变量、凭证和请求
    page.ts            页面引擎组装和元素事件分发
    page-navigation.ts 页面跳转校验和引擎绑定
    logic-nodes.ts     流程节点注册与动作
    request-node.ts    请求参数、契约检查和响应解析
    material-session.ts 每个引擎独立持有的物料能力、实时值和绑定
    execution-order.ts 可达节点的执行顺序
    execute.ts         HyperValue 求值
    material-state.ts  物料状态、能力和字段写入
  react/               React 适配层
    page.tsx           页面会话生命周期和元素订阅
    design.tsx         编辑态渲染
    renderer.tsx       共享 React 渲染
    app-context.tsx    应用 Provider 和 Hooks
test/                 核心流程测试
```

`react/` 依赖 `core/`，核心层不引用 React 或包根入口。两个目录均为内部实现，调用方统一从 `@origamix/runtime` 导入。

## 接口

```tsx
import { OrigamixPage } from '@origamix/runtime';

<OrigamixPage key={revisionId} schema={schema} materials={materials} />;
```

调用者提供 Schema 和物料注册表。Runtime 负责页面运行状态和 React 渲染。组件按元素订阅更新，渲染时会检查物料并捕获错误；可选 `onOutcome` 返回诊断，`renderError` 允许调用者提供重试界面。调用方可以通过改变 `OrigamixPage` 的 React `key` 开启新会话。

该根入口也导出 `DesignRenderer`、`MaterialRegistry`、`RuntimeMaterialProps`、`RuntimeDiagnostic`、`RuntimeOutcome` 和 `findUnknownMaterialTypes`。UI 风格、诊断上传及页面刷新属于调用方；生成项目的应用外壳直接使用 Shared，页面渲染无需 App 或 Server。

## 跨页面状态与请求

宿主为每个应用创建一个实例，在路由外挂载 Provider。传入的 `config` 是项目清单的 `application` 字段。相对 BaseURL 需要宿主提供可信来源。

```tsx
import { createOrigamixApp, OrigamixAppProvider } from '@origamix/runtime';

const app = createOrigamixApp(config, { origin: window.location.origin });
await app.initialize();

<OrigamixAppProvider app={app}>{children}</OrigamixAppProvider>;
```

子组件通过 `useOrigamixApp()` 获取实例，通过 `useAppVariable('userInfo')` 订阅一个变量。Store 返回只读快照，`setMany` 先校验整批写入。页面卸载只释放自己的绑定，宿主销毁时调用 `app.dispose()` 取消请求并清除所有订阅。

「设置全局变量」的 `scope` 可选 `app` 或 `page`，省略时写入页面。属性设置直接引用 `app.userInfo.name` 时可开启 `follow`，持续订阅到该属性被重新设置或页面销毁。普通函数参数在执行时取值。

在自定义 JS 节点里，使用绑定的结果参数（这里命名为 `response`）自行处理登录。请避免将参数命名为 `app`，同名参数会遮蔽应用上下文。

```js
app.store.set('userInfo', response.data.data.userInfo);
app.auth.setToken(response.data.data.token);
```

Cookie 模式在服务端确认后调用 `app.auth.setAuthenticated(true)`。退出时调用 `app.auth.clear()` 并按需调用 `app.store.reset('userInfo')`。清除内存状态不会销毁服务端会话。凭证只能写入认证模块，不应放进普通变量、项目文件或日志。

## 事件逻辑

[logic-nodes.ts](src/core/logic-nodes.ts) 注册 `interfaceRequest`、`setElementProps`、`emitElementAction`、`visibleElement`、`condition`、`setGlobalVariable`、`openModalDrawer` 和 `closeModalDrawer`。属性、变量和方法节点使用 `setters` 数组，显隐节点使用 `elementIds`；弹窗操作只接受 `modal` / `drawer` 元素。

节点名称和参数类型由 Shared 的 `flow/flow-node-manifest.ts` 契约派生，实现表必须覆盖除引擎自带 `start` 外的所有节点。引擎传入的参数先按同一契约校验，失败会抛出错误并阻止该节点动作。`customJS` 通过统一求值器执行函数。Shared 作为构建依赖内联到发布产物，独立项目无需额外安装 Shared。

取值字段统一使用 Shared 的 `HyperValue`：`{ type, value }`。字面值类型为 `string`、`number`、`boolean` 和 `null`；`contextValue` 读取 `state.elementId.property`、`event.payload.path`、`global.name`、`app.userInfo.name` 或 `result.nodeId.path`。函数参数也可绑定 `method.elementId.methodName`。上下文读取拒绝原型链路径。

[execute.ts](src/core/execute.ts) 为所有节点统一求值：`expression` 执行表达式；`function` 根据 `{ params: [{ name, value: contextPath }], body }` 按顺序绑定参数并执行函数体，等待 Promise 返回值。`customJS` 的 `value` 使用函数类型。方法节点将求值结果作为单个参数传入，数组不展开。请求节点仍返回 `{ ok, status, data, error }`，支持 HTTP(S) URL。应用实例提供 BaseURL 时也支持相对路径，凭证由应用请求策略决定。脚本失败时会停止本次事件的后续动作，下一次触发可重新执行。`OrigamixPage` 的可选回调 `onFlowError(error)` 会收到原始错误，调用方决定如何处理。传给 `onOutcome` 的诊断仍只包含安全摘要。

项目 JavaScript 在页面环境中执行，求值器本身不是沙箱。工作台预览继续使用既有的 sandbox iframe，不接收后端凭据或 Desktop bridge；生成页面在自身宿主环境中运行。Editor 和 Server 不执行项目代码。节点契约 1.0 不接受原来的原始值和 `$ref` 格式。

## 验证与构建

在仓库根目录：

```sh
pnpm --filter @origamix/runtime lint
pnpm --filter @origamix/runtime typecheck
pnpm --filter @origamix/runtime test
pnpm --filter @origamix/runtime build
```

构建输出 ESM 和声明到 `dist/`，React 是 peer dependency。影响生成项目的变更还需 Server `test:template`。维护约束见 [AGENTS.md](AGENTS.md)。

## 完整渲染示例

在使用 Ant Design 物料的 React 项目中，页面入口可以写为：

```tsx
import { OrigamixPage } from '@origamix/runtime';
import materials from '@origamix/materials/antd';
import schema from './schema.json';

const Page = (): React.JSX.Element => (
  <OrigamixPage
    schema={schema}
    materials={materials}
    renderError={(_error, retry) => (
      <main role='alert'>
        页面渲染失败。<button onClick={retry}>重试</button>
      </main>
    )}
  />
);

export default Page;
```

调用项目需要直接声明 Runtime、Materials 及其 peer dependencies，并启用 TypeScript JSON 导入；Schema 示例见 [Shared README](../shared/README.md)。样式由调用者导入，生成项目的 [index.css](../template/src/index.css) 包含 Tailwind 样式入口和已安装物料的扫描路径，Runtime 不会注入工作台主题。

渲染异常由页面级边界兜底；每个 Schema 元素另有局部边界，运行态与设计态共用。未知物料或单个物料失败时，仅替换对应子树，兄弟元素继续显示；容器自身失败仍会隐藏其子树。`renderError` 自定义页面级错误，`renderElementError({ diagnostic, error, retry })` 自定义元素占位。默认占位保留布局框和设计态 frame 属性，提供错误详情与重试；设计弹层即使尚未打开也能显示失败占位。普通事件处理器、异步回调和 SSR 异常不由 React ErrorBoundary 捕获，流程执行错误通过 `onFlowError` 交给调用方。

`OrigamixPage` 和 `DesignRenderer` 均接受 `onDiagnosticsChange`、`onOutcome`、`onRenderError` 与 `renderElementError`。`onDiagnosticsChange` 返回当前诊断集合，元素诊断含 `elementId`、`materialType`、`scope: 'page' | 'layout'`；`onOutcome` 从相同集合派生，只要仍有诊断就为 `failed`，不代表整个页面不可用。删除、隐藏或成功恢复元素会移除对应诊断。`safeMessage` 是适合宿主传输的通用摘要；`onRenderError(error, diagnostic, componentStack)` 及展示钩子的 `error` 提供本地原始异常，宿主不要直接传输或持久化其中的敏感内容。

点击重试仅重挂失败子树，不重放事件或流程。元素输入或对应物料实现发生变化时自动重试，无关元素更新不会重试。页面会话重建时会清空原会话诊断。成功诊断不证明所有交互、样式或服务端校验已通过。

请求头、查询参数和请求体通过函数返回值配置；条件节点直接按表达式或函数结果判断真假，不维护额外比较操作符。请求保留 10 秒超时与无宿主凭据的执行约束。

## 物料能力与业务状态

物料运行注册表携带 origamixRuntime：可序列化 Manifest.context 能力、默认值、初始业务值与事件投影函数。没有把 Server 或 Editor 引入 Runtime。installMaterialState 在当前 Engine 关联暂态读值投影与窄的组件回调；投影随 Engine 释放。它不是另一个 Working Schema。

用户输入先发布到读值投影，再触发事件；setElementProps 对 context.writable 校验后更新投影与目标元素。state 引用只允许 context.variables 的业务路径，method 只允许公开可调用方法。事件参数在 start 捕获为本次调用的独立快照，异步事件不共享一个可变载荷。

React 按元素订阅不可变的 Engine 节点，更新输出文本不会重建正在输入的其他控件。Form 的字段绑定由 Materials 的公共注册层处理；程序写入与字段方法同时维护字段值及整表读值。新增回归见 test/logic-nodes.test.ts，覆盖异步事件隔离、白名单与源 Schema 不变；界面焦点和原生控件转换仍需实际交互验收。

## 编辑态与运行态

`@origamix/runtime` 是唯一公开入口。工作区与发布包均消费 `dist/index.js` 与内联后的声明；生成项目无需安装 Shared 或 Editor。

`OrigamixPage` 创建运行状态、变量、事件和异步流程会话。卸载或更换会话时中止请求，并阻止旧调用的后续状态写入。`DesignRenderer` 只解析布局并调用物料，复用稳定的 MaterialView；不创建执行引擎、绑定业务事件、执行 init/表达式/函数，也不注入运行写值和方法注册回调。Editor 通过 renderElement 提供选择、拖拽、容器占位与覆盖层。

物料收到 `om_mode: 'design' | 'render'`，设计占位通过 om_dropPlaceholder 提供；运行态通过 om_setRuntimeState、om_setContextActions 上报业务状态和注册方法。内置物料在设计态允许 Tabs 等必要设计交互，但跳过运行生命周期；自定义组件也必须遵守此约定。

既有页面源码使用旧 `@origamix/runtime/react` 导入时，需要显式改成根入口；Origamix 不自动改写用户已有页面源码。新生成页面直接使用根入口。

工作区与发布包统一从 `dist` 消费 JavaScript 和类型声明。单独构建时先构建 Shared，再构建 Runtime；根 `pnpm build:libs` 按依赖顺序准备这些产物。

Runtime 包随应用统一发布。运行态和设计态只接受声明当前 Schema 版本的页面，旧版本页面需要先用对应版本的工具处理。

## 页面导航与应用外壳

Template 根据项目清单配置路由和布局，使用 `@origamix/materials/antd/layout` 的 `ApplicationShell`。Runtime 在应用实例内共享业务状态，页面单独管理各自的流程和元素。工作台的独立预览读取当前页面的 Working 草稿。

宿主通过 [PageNavigationProvider](src/react/page-navigation.tsx) 提供允许访问的页面列表和跳转回调。流程节点 `navigatePage` 使用稳定的页面 ID。目标不在列表中时会抛出错误，宿主不会收到跳转请求。

```tsx
import { OrigamixPage, PageNavigationProvider } from '@origamix/runtime';

<PageNavigationProvider pages={pages} onNavigate={openPage}>
  <OrigamixPage schema={schema} materials={materials} />
</PageNavigationProvider>;
```

## 运行观测

给 `OrigamixPage` 传入可选的 `onObservation(record)`，可接收版本化的渲染状态、流程执行、节点结果和 HTTP 请求结果。同一次流程执行使用相同的 `runtimeSessionId` 和 `executionId`。渲染耗时以 Runtime 开始装配到首次 React 提交后的报告为口径。请求返回 HTTP 错误但流程继续时，请求和流程分别记录各自的结果。

观测回调异步交付。字段包含稳定标识、耗时、结果和固定错误码。现有 `onDiagnosticsChange` 继续提供当前物料与页面诊断。是否展示或保存记录由宿主决定。

事件流程按拓扑顺序串行执行。一次事件中，被选中的分支可激活后继节点，汇合节点在可达的前置节点之后执行一次。物料方法拒绝时，节点报告失败并停止推进当前事件流程。

### 预览会话

工作台在隔离 iframe 内创建应用。传入 `preview: { workbenchOrigin, simulateLogin }` 后，应用请求拒绝工作台同源地址，强制省略浏览器凭据，且不会用工作台地址补全相对 BaseURL。模拟登录在初始化后清空令牌并标记登录，后续 `auth.clear()` 和失效响应仍可清除登录状态。生成应用不传此选项。

### 应用初始化

在创建路由前等待 `app.initialize()`。配置了 `application.onInit` 时，应用复用流程引擎执行一次初始化。并发调用共享同一 Promise，成功后重复调用不会再运行。可通过 `app.status` 读取 created、initializing、ready、error 或 disposed。

请求返回配置的认证失效状态码时，条件节点仍能读取结果。其他请求错误和脚本异常会中止初始化，清空认证状态并恢复变量默认值。再次调用 `initialize()` 可重试。销毁实例会取消进行中的初始化，并阻止已结束流程的异步回调继续写入。

## 源码阅读入口

[流程入口](src/core/flow.ts) 在每次回调开始时复制事件首参。节点从本次执行上下文读取 event.payload 和节点结果。引擎销毁时取消请求并清理[属性绑定](src/core/property-binding.ts)。

## 项目接口请求

`createOrigamixApp(application, { api, environmentId, origin })` 使用指定环境的服务地址。`app.apiRequest(apiId, { path, query, header, body }, signal)` 与项目接口节点共用请求实现。HTTP 或业务失败返回 `{ ok: false, status, data, error }`。参数错误、网络错误和中止会拒绝 Promise，流程节点捕获后返回状态码 0。应用销毁时取消请求并清除内存凭据。

只有明确设置 `auth: "inherit"` 的服务才继承应用请求头和认证策略。登录和刷新成功时从原始响应的 `tokenPath` 读取凭据，默认取 `data.token`。刷新由流程显式触发，不自动重放写请求。预览使用独立 HTTP(S) 地址，禁止向工作台同源发送请求，始终省略浏览器 Cookie。
