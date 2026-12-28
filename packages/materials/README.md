# @origamix/materials

本包提供 Ant Design 页面组件、编辑配置和校验规则。添加物料时，把组件和配置放到同一个物料目录，再生成清单。

## 安装与启动

仓库内执行 `pnpm --filter @origamix/materials... build`。独立项目见[发布包用法](README.public.md)。

## API 与用法

运行页面使用 `@origamix/materials/antd`，编辑注册只在工作区使用。要增加一个字段，从[物料定义](#添加或扩展物料)开始。

[包入口](#包入口) · [状态与事件](#属性事件与运行状态) · [运行时接入](#运行时接入) · [验证](#开发与发布)

属性面板、事件与逻辑流读值的完整配置契约，见 [物料定义实现](src/material-definition.ts)。

## 登录页和登录卡片

在编辑器的「组合模块」选择「登录页」或「登录卡片」。整页支持居中、左右分栏和背景图，卡片可独立插入容器。配置完成后，表单、图片、按钮及事件流都能单独修改。原有「登录表单」仅演示校验和请求，不写入应用认证状态。

- 先在项目中启用对应认证方式，指定登录页和首页，并配置请求基地址、凭证策略及免认证接口。模块不会修改这些项目设置。
- 表单校验通过后以 JSON POST 提交字段。Token 示例读取响应顶层的 `token`，Cookie 示例要求响应顶层的 `success` 为 `true`，并依赖服务端建立会话和项目允许携带 Cookie。业务响应格式不同时，修改表单 `onFinish` 流程中的自定义 JS。认证成功后由应用路由守卫切换首页。
- 手机短信模式单独向短信接口 POST `{ phone }`。图片验证码直接加载图片地址，点击刷新会更新 `_refresh` 查询参数。图片资源按文档地址解析，不经过应用请求拦截器。
- 「记住我」与「用户协议」使用复选框组，勾选值为 `[true]`，协议必选。会话期限由服务端决定，模块不存储密码或凭证。登录恢复需另行配置应用初始化。

## 基础表单和基础列表

「基础表单页」需要配置保存接口。原生提交触发表单校验，校验成功后以 JSON 提交，失败时保留输入。组合中的「取消」重置当前表单，业务页面可以改成关闭或返回。

「基础列表」展示标题、摘要和状态。属性面板可编辑记录及空状态，逻辑流可更新 `items`。配置操作文案和 `onItemAction` 后，事件提供当前记录的 `id` 和 `item`。

## 包入口

| 入口                                  | 消费方与用途                                             |
| ------------------------------------- | -------------------------------------------------------- |
| `@origamix/materials/antd`            | Runtime/生成页面使用的组件注册表                         |
| `@origamix/materials/antd/editor`     | 工作区内部编辑器使用的分组、清单与扩展注册               |
| `@origamix/materials/antd/layout`     | 基于 Ant Design 的共享应用外壳，供布局预览和生成项目使用 |
| `@origamix/materials/antd/manifest`   | Server、Agent 使用的纯数据物料清单                       |
| `@origamix/materials/antd/validation` | 物料字段与跨元素语义校验，不加载组件                     |

## 源码目录

| 路径                                      | 内容                                                      |
| ----------------------------------------- | --------------------------------------------------------- |
| `src/`                                    | 通用物料类型、属性 Schema 提取、Manifest 和编辑元数据装配 |
| `src/editor-controls/`                    | 各物料家族可共用的属性编辑控件和 Hook                     |
| `antd/<material>/`                        | 单个 Ant Design 物料的组件和配置                          |
| `antd/definition/`                        | 接入 Ant Design 物料版本、表单协议和运行时组件注册        |
| `antd/property-editors/`、`antd/plugins/` | Ant Design 物料的专用编辑控件和插件                       |
| `antd/grid/`、`antd/layout/`              | Ant Design 栅格和生成项目外壳                             |
| `antd/utils/`                             | Ant Design 物料共用的值转换、校验和容器样式计算           |
| `scripts/`、`antd/generated/`             | 清单生成脚本、纯数据清单和运行组件映射                    |

表格列和选项通过 [useCollectionDraft](antd/property-editors/collection/use-collection-draft.ts) 管理弹窗草稿、排序与提交。分页配置归入 `columns/`，树形数据与页签配置归入 `data-source/`。

新增 Ant Design 物料时，从 `antd/definition/define-material.ts` 使用 `defineMaterial`。通用定义代码通过参数接收物料版本和附加属性。

`antd/editor` 提供 `materialGroups`、`antdMaterialManifest` 和 `editorPlugins`。`antd` 提供运行注册表和 `materialSet`，供加载方核对物料版本。

消费页面需要 Ant Design 样式及 Tailwind；Tailwind v4 应通过 `@source` 显式扫描已安装的 `@origamix/materials/dist`。App 与生成项目模板已配置各自的源码/安装包路径。

物料注册键、Manifest 和 Schema 的 `type` 必须一致。删除物料或改名时同步更新相关契约与调用方，不保留历史别名或旧格式转换。

## 开发与发布

在仓库根目录：

```sh
pnpm --filter @origamix/materials lint
pnpm --filter @origamix/materials typecheck
pnpm --filter @origamix/materials test
pnpm --filter @origamix/materials... build
```

`build`、`typecheck` 和 `test` 会先生成 Manifest 和运行组件映射，生成失败则中止。生成文件是可见、受版本管理的源码依赖，必须随物料配置一起提交，禁止手动修改。公共属性、生命周期和版本由纯数据辅助统一补齐，不逐物料重复输出；编辑器和运行时统一通过 `antd/manifest.ts` 引用。`pnpm --filter @origamix/materials manifest:check` 只检查一致性，不写文件；首次检查前准备 Shared/Runtime。根 `pnpm check` 和 `pnpm check:staged` 各校验一次已提交的 Manifest，再用同一份产物执行构建、类型检查与测试。`pnpm --filter @origamix/materials manifest:watch` 可单独监听配置及共享依赖；每轮使用新进程加载最新模块，成功后原子替换文件，无变化不写入；使用源码目录轮询以规避原生文件监听数量限制，不扫描依赖或构建产物。桌面和 Web 的开发启动器在每轮 Materials 构建前生成一次清单，再顺序构建 Materials 和 Server。生成文件不会触发第二轮构建。配置应能在 Node 中加载，浏览器专属组件使用 lazy 引入。

tsdown 输出到 `dist/`；根 `pnpm pack:npm` 构建并生成 tarball。工作区使用 public 与 internal 两组 dist 入口，npm 归档公开 runtime／Manifest／纯校验入口。根 `pnpm typecheck` 会先按依赖顺序构建库；单独运行 App、Server 的类型检查前，先执行 `pnpm --filter @origamix/materials... build`。Shared 的代码与类型、Runtime 的物料注入类型均内联，不成为安装依赖。React、Ant Design、Runtime、Lucide 为运行 peer dependencies；UI 是工作区内部编辑依赖，npm 归档不声明该私有 peer。模板应用壳使用 Ant Design 控件。

维护约束见 [AGENTS.md](AGENTS.md)。

## 添加或扩展物料

以已经迁移的按钮物料为参考，按以下顺序维护同一份类型和默认值：

1. 在 `antd/<material>/index.tsx` 编写 Ant Design 适配组件，参考 [按钮组件](antd/button/index.tsx)。使用包内运行属性契约，剥离引擎注入属性，避免传入 DOM。
2. 在 `material-config.ts` 使用 `defineMaterial({ type, title, ..., Component, editorConfig })` 定义元信息、默认值、上下文和 panels，参考 [按钮配置](antd/button/material-config.ts)。版本统一来自 [material-set.ts](antd/material-set.ts)。
3. 普通属性从 `uiType`、静态 `options`、数值 `min/max`、`required` 和 `defaultValue` 推导协议；自定义组件和复杂属性显式补充 `schema`，参考 [表格配置](antd/table/material-config.ts)。`schema` 是完整覆盖，内部 `#` 引用相对于该字段的 Schema，生成时自动调整嵌入位置；`hidden: true` 声明协议支持但不在面板显示的字段。顶层 `defaultProps` 可省略，用于定义需要写入页面 Schema 的初值（包括复杂初值），同字段不要再重复定义默认值；组件自身默认行为无需重复写入。生成时拒绝协议未声明的默认字段，生成器同时执行默认值的完整 Schema 和物料语义校验。删除字段配置时同时移除其默认值；仅隐藏控件、仍需持久化时使用 `hidden: true`。
4. 运行组件从同目录的 `index.tsx` 默认导出，编辑配置加入 [antd/editor.ts](antd/editor.ts)。生成器从 `antd/*/material-config.ts` 同时生成公开清单和运行组件映射，按定义目录排序。根物料 `basicPage` 单独注册，编辑器的分组与顺序由 `antd/editor.ts` 维护。Agent 的上下文按 [物料优先级](antd/manifest.ts) 排列，新物料默认排在已设优先级的物料之后。
5. 运行包检查与根检查，在编辑器、预览和生成项目中验证属性、上下文及亮暗主题。自动测试只补已有清单一致性场景中的必要约束。

`defineMaterial` 是仓库内部的定义辅助函数。包未导出根入口。在 `antd/<material>/material-config.ts` 中使用相对路径导入。

```ts
import { defineMaterial } from '../definition/define-material';
```

Server 消费 Manifest 与不依赖 React 的 validation 入口，不能让清单入口通过组件或编辑配置间接加载 React。新增类型可以扩展注册表；重命名或删除已有类型必须同时考虑保留的 Working、历史 Revision 和生成项目。

## 属性、事件与运行状态

完整字段清单见 [物料类型](src/material.ts)。属性面板只配置选定的基础类型和中文枚举；原生 ReactNode、style/classNames、函数和回调不放入普通属性控件。Button.text、Text.text、Upload.text 等是物料自己声明的字符串文案。页面和容器的「样式」面板可按全部或四边设置内外边距。清单接受像素数值或包含 top、right、bottom、left 的对象。

Manifest.context.variables 是逻辑流**读取**白名单，context.writable 是独立的**写入运行状态**白名单，context.actions 声明可调用方法，context.events 是事件入口。propsSchema 只描述设计期配置，不自动成为读写能力。Button 可读 text/loading，Input 只可读 value。Editor、Server 与 Runtime 均遵循该边界。

事件在独立面板显示中文名称与真实属性名。linkageShow 默认 AND；确有组合模式的控件显式使用 linkageMode=any。隐藏控件或事件不静默删除配置和已有绑定。属性面板内的配置直接更新，不提供额外的“更新属性／取消修改”按钮；不完整输入保留在本地并显示错误。弹窗配置使用独立草稿，确认后沿用同一 Working 更新通路，取消不提交。

## 结构化配置

- Table：专用列编辑器和按列录入的数据编辑器。列支持稳定 key、字段、标题、宽度、对齐、固定、省略、隐藏、增删与排序；数据单元格仅文本、数字、布尔值或 null。分页只有 pagination:false 或分页对象一处配置，开关派生自它；分页开启、简洁模式控制字段显隐。当前为本地分页，total 来源于完整数据长度。运行时将配置的 position 转为当前 Ant Design placement，onChange 先同步页码和每页条数再执行流。
- Checkbox/Radio/Select：属性面板以简表展示选项名、值和删除操作；点击“配置选项”打开弹窗，支持名称、明确类型的值、逐项禁用、增删和排序。弹窗确认后提交，取消不提交，简表删除直接生效；Select 仅 string/number，Checkbox/Radio 也支持 boolean。默认选中值与选项结构分开，不使用 isDefault。
- Tree/TreeSelect/Cascader：各自的树状数据模型编辑器；Tree 的初始选中、勾选和展开键从已配置节点中选择。重复键、失效引用应修正后再保存。
- Tabs：文本页签模型编辑器；画布子内容用公共 tabKey 关联父级页签。未指定时归第一页；Server 拒绝失效归属，运行时不允许删除仍含画布子内容的页签。editable-card 的增删只改变运行态。
- Form：字段初始值结构化编辑器。输入物料用 fieldName/fieldLabel/fieldRequired 绑定到具名 Form.Item；必填规则由公共表单绑定层实现，不把验证函数写入 Schema。公开 validateFields/resetFields/setFieldsValue 方法，支持 onValuesChange/onFinish/onFinishFailed。

日期和时间的配置与可读值使用规范字符串，Dayjs 只存在于原生控件边界；日期范围清空为 [null,null]，单值日期/时间清空为 null。展示 format 不改变业务值类型。范围、Slider、Radio 按钮风格、Form 布局、分页和浮层的模式字段均有对应显隐。

Upload 无 action 时只选择文件，不发送请求；流只能读取文件描述投影，不包含 File/Blob/xhr。onRemove 是允许移除的通知，不承诺逻辑流异步取消。原生 title、footer、icon、装饰节点等不通过文本输入伪装成基础类型。

## 运行时接入

每个物料只提供 `material-config.ts` 和物料组件，不需要额外的运行适配器。配置声明属性与上下文能力；组件计算初始状态、发布变化并整理事件参数。`runtime.ts` 从生成清单绑定能力、生命周期和公共 Form 字段边界，不导入 Editor/UI。Form 字段默认绑定 `value`，只有 Switch 等不同绑定才在物料配置中声明 `valueProp: 'checked'`。

Runtime 注入 `om_setRuntimeState` 与 `om_setContextActions`；组件在布局 effect 中发布初始状态、注册方法，再由公共注册层执行 `init`。用户操作先同步状态，再调用事件回调，回调只传一个可序列化业务对象，例如 `onChange?.({ value })`，不传 DOM 事件、Dayjs 或文件对象。逻辑流通过 `event.payload` 读取，异步调用各自保留快照。`MaterialEventProps` 可用于将第三方控件的原生事件类型替换为物料业务事件类型。

输入的本地状态与运行时读值投影同步，不因每次输入重建 Engine 组件；逻辑流主动写值才更新对应渲染元素。字段方法及程序写值同步 Form 和控件投影。控件通过共享的 `useRuntimeValue` 接收流程写入，同一个值再次写入也能覆盖用户操作后的本地显示。这些都是临时运行态，不会写 Working、创建 Revision 或 Apply。

basicPage 作为 rootMaterials/rootManifests 单独导出：App 注册到 Editor 和校验目录，但不加入拖入物料组。FloatButton 仍不注册。打开页面不会改写数据。普通属性编辑保留其他字段；已移除的顶层属性只通过“移除已失效属性”显式清理，并经同一 Working 操作管道提交。该操作不会改动其他元素、历史 Revision 或真实项目文件。新提交的未知属性、非法值和旧枚举仍由 Server 严格拒绝，不做值转换。

物料运行、清单与编辑入口保持分离；清单可序列化，生成项目不需要 editor-only peers。修改后必须先构建 Materials，再组装 Server/Desktop 并重载受检环境；验收见各包 AGENTS.md。

## 契约版本

Materials 包与应用统一发布；物料集及各物料 Manifest 的契约版本由 Shared `MATERIAL_CONTRACT_VERSION` 提供，独立遵循 SemVer，不随普通应用发布递增。项目声明物料集 ID 与契约版本，loader 核对实际模块。Schema 使用独立 `SCHEMA_VERSION`；不兼容时不会自动迁移，页面属性与能力继续按 Manifest 校验。

## 单包与入口隔离

Materials 保持一个包，通过 `antd`、`antd/editor`、`antd/manifest` 区分页面运行、内部编辑集成和纯数据校验。运行项目通过 `antd` 和 `antd/layout` 加载页面物料与应用外壳，Server 只导入 Manifest 与 validation；不得从运行入口反向加载编辑配置。`@origamix/ui` 保持私有，只由 Origamix 内部编辑宿主提供，不作为用户运行项目的安装要求。可选编辑 peer 不代表 UI 对外发布。

归档和入口隔离规则见[包产物契约](../../site/docs/architecture/development.md)。内部编辑入口不作为 npm 公共接口。

布局默认占位由 Manifest.layout 声明，子元素能力由 acceptsChildren 声明；布局不是容器能力。公共 layout 前缀属性由 Runtime 的共享布局节点消费，页面和普通容器支持流式与横向/纵向弹性排列。普通容器还可在“布局方式”中选用栅格布局，表单可在“字段栅格列数”中启用栅格。两者均使用 Ant Design 的 Row 和 Col，将直接子元素按顺序排入 2、3、4 或 6 个等宽列，满列后自动换行。表单的标签与控件布局独立配置。详见[物料与画布布局方案](src/layout-properties.ts)。

表格列配置在属性面板中以简表展示列名、字段和删除操作；点击“配置列”打开弹窗，编辑列名、字段、宽度、对齐、固定和超出省略，并支持上移、下移、删除与添加列。弹窗确认后一次更新，取消不提交；已有列的其他合法字段保持原值。

表格分页配置直接更新，不再提供“更新分页”和“取消修改”按钮；非法页码或每页条数只保留为本地输入，修正为正整数后才提交。

物料专属跨字段与跨元素校验统一在 [antd/validation.ts](antd/validation.ts)，编辑控件与 Server 共用。标识按 JSON 原始类型比较，数字 `1` 与文本 `"1"` 不视为同一标识；未知物料不因字段名碰巧相同而套用 Ant Design 的规则。普通属性编辑保留其他字段，失效字段通过属性面板的“移除已失效属性”显式清理。

树、树选择和级联选择的节点数据通过“配置节点”弹窗编辑，支持层级、排序、增删及属性设置，确认后生效。表单初始值、页签及节点选择在属性面板内直接生效；保留无效输入草稿，外部属性变化时同步新值。

支持表单绑定的控件在 `defineMaterial` 中声明 `formField: true`，按需声明 `valueProp`（默认 `value`）。构建时组合公共字段协议，antd.form 插件在 Editor 中提供独立“表单项”面板；仅在最近的表单祖先内展示，允许中间包含布局容器，不修改共享 panels。字段名、标签、提示、必填与校验规则分别存于 `fieldName`、`fieldLabel`、`fieldTooltip`、`fieldRequired`、`fieldRules`。设计态展示 Form.Item 外观，运行态在最近的 Form 上下文中绑定值并校验；表单外的配置保留但不启用。规则支持长度、数值范围、邮箱、网址和正则，使用声明式数据，不保存回调。字段名在同一表单的全部后代中唯一，嵌套表单独立计数。

`/antd/editor` 导出 `createAntdFormPlugin` 与 `editorPlugins`。App 通过 EditorMaterialRegistration.plugins 安装到统一插件宿主。defineMaterial 保留 formField 标记并生成协议，不再隐式注入 Form 面板；插件采用同一 EditorPlugin 契约，元数据工厂仅使用其类型，避免 Node Manifest/注册检查加载 Monaco。面板字段由已安装 Manifest 验证，布局和原子物料配置保持原样。运行时及纯 Manifest 发布入口不引用 Editor。

## 源码阅读入口

[运行时注册](antd/register-material.tsx) 连接物料与表单。[字段组件](antd/form/runtime-field.tsx) 注册时只同步当前字段。批量赋值和重置仍通过 [Form](antd/form/index.tsx) 同步整表。

## 项目代码物料

应用通过 `projectMaterials(installedMaterials)` 注册项目物料，并将同一份安装列表传给 `OrigamixPage`。导入 UMD 时，使用 CommonJS 分支暴露以下入口。默认参数可以填写 `{"amount":18}`。

```js
module.exports = {
  register({ React }) {
    return function SalesCard({ amount }) {
      return React.createElement('span', null, '销售额 ' + amount);
    };
  },
};
```

宿主提供 React、ReactDOM、dayjs。返回的函数组件和内置物料共用 React 树。仅提供 mount 的脚本缺少适配入口。设计态只展示名称及版本。预览授权后代码拥有当前应用的访问权限，请先审查脚本和样式。

需要表单和流程能力时，在物料包中声明 `adapter: "react"` 及 `contract`。例如受控选择器可以使用以下声明。

```json
{
  "props": { "value": "string", "placeholder": "string" },
  "state": ["value"],
  "writable": ["value"],
  "events": ["onChange"],
  "actions": ["reset"],
  "editorConfig": [{ "field": "placeholder", "label": "未选择提示" }],
  "formField": true
}
```

组件读取 `props.value`，选择后调用 `props.onChange(id)`。页面可将事件绑定到请求流程，读取选择值或调用 reset。重置默认回到实例的初始值。其他动作通过 `props.registerActions({ ... })` 注册，使用其返回值作为 effect 清理函数。用 `props.publishState({ ... })` 发布契约中声明的状态。
