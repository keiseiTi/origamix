# @origamix/shared

本包提供 App、Server 和 Runtime 共用的类型、Schema 和校验函数。公共 API 从 [src/index.ts](src/index.ts) 导出。工作区也从 `dist/` 加载这个包，改完导出后先重新构建。

## 安装与启动

独立项目执行 `pnpm add @origamix/shared`。仓库内使用 `workspace:*`，运行 `pnpm --filter @origamix/shared build` 准备入口。

## API 与用法

从包根入口导入校验函数。输入为未知 JSON 时先检查结构，再读取页面数据。

[页面与编辑请求](#页面和编辑请求) · [流程与版本](#流程节点和版本) · [本地检查](#本地检查)

```ts
import { isPageSchema, validatePage, type OrigamixPageSchema } from '@origamix/shared';

const readPage = (input: unknown): OrigamixPageSchema => {
  if (isPageSchema(input)) return input;
  throw new Error(JSON.stringify(validatePage(input)));
};
```

## 找代码

| 要查什么                                     | 看哪里                       |
| -------------------------------------------- | ---------------------------- |
| 页面 Schema、编辑操作、版本保存与 Apply 请求 | [page/](src/page/)           |
| 项目清单、布局、菜单和路由配置               | [project/](src/project/)     |
| 流程节点参数、连线规则和 HyperValue          | [flow/](src/flow/)           |
| Agent Run、消息、事件和终态                  | [agent/](src/agent/)         |
| 物料属性、方法和事件声明                     | [material/](src/material/)   |
| 区块定义和展开操作                           | [block/](src/block/)         |
| HTTP 响应、桌面桥和预览消息                  | [transport/](src/transport/) |

## 页面和编辑请求

用 `validatePage` 检查读入的 Schema。它会检查字段、布局引用和流程连线等关系。物料属性是否有效、页面是否归当前项目、Working 版本是否过期，由 Server 检查。

这是一个只有根容器的页面。示例沿用工作台新建页面时使用的 `container` 物料。

```json
{
  "elements": { "element_root": { "type": "container", "props": {} } },
  "layout": { "root": "element_root", "structure": { "element_root": [] } },
  "flows": {},
  "bindElements": [],
  "context": { "globalVariables": [] },
  "extensions": { "origamix": { "schemaVersion": "1.0.0" } }
}
```

视觉编辑提交到 `/api/v1/pages/working-operations/apply`，请求体如下。

```json
{
  "projectId": "project_example",
  "pageId": "page_example",
  "baseWorkingVersion": 1,
  "operations": [
    { "operation": "updateElementProps", "elementId": "element_root", "set": { "padding": 16 } }
  ]
}
```

从当前页面的读取结果取页面 ID 和 `baseWorkingVersion`。视觉编辑用 [ApplyWorkingOperationsSchema](src/page/page-api.ts)，Agent 终态工具用 [SchemaOperationBatch](src/page/schema-operation.ts)。

Working 是正在改的草稿，`workingVersion` 用于并发检查。显式保存会创建 Revision，Apply 将已保存版本写到项目文件。只修改一个事件的绑定时，使用 `setElementEventBinding` 或 `removeElementEventBinding`。`setElementBindings` 会替换整张绑定表。

## 流程节点和版本

用 `getFlowNodeManifest(type)` 查节点参数，用 `isFlowNodeProps(type, data)` 校验参数结构。编辑器创建节点时先复制 `defaultProps`。默认值里可能还有待填写的 URL、元素 ID 或属性名。

`ORIGAMIX_VERSION` 是包的发布版本。`SCHEMA_VERSION` 和 `MATERIAL_CONTRACT_VERSION` 分别用于页面和物料契约。页面版本写在 `extensions.origamix.schemaVersion`，项目在清单中记录 `framework` 和 `materialSet`。当前内置物料集是 `official-antd@1.0.0`。版本规则见 [version.ts](src/version.ts)。

## 本地检查

在仓库根目录运行：

```sh
pnpm --filter @origamix/shared lint
pnpm --filter @origamix/shared typecheck
pnpm --filter @origamix/shared test
pnpm --filter @origamix/shared build
```

改了公共协议，再用 `pnpm check` 验证消费方。维护约定见 [AGENTS.md](AGENTS.md)。

## 项目应用协议

项目清单的可选 `application` 字段由 [application.ts](src/project/application.ts) 定义。`defaultApplicationConfig()` 创建互相独立的初始配置，`applicationIssue(config, pages, shell)` 检查变量、默认值、认证规则和公开页面引用。可选的 `application.onInit` 保存初始化流程及节点坐标。[初始化校验](src/project/initialization.ts) 限制可用节点、变量作用域及前序结果引用。变量声明和请求配置属于项目，实际变量值与凭证仅属于运行实例。

## 源码阅读入口

[组合模块入口](src/block/block.ts) 先校验参数并分配标识，再通过[引用重写](src/block/block-references.ts)生成独立的元素和流程。只重写结构化引用，脚本内容保持原样。

## 物料包和锁定版本

[物料包协议](src/material/package.ts)使用 name、version、title、description 和 kind。名称由小写字母开头，可含数字和短横线。version 为精确的语义化版本。schema 包携带完整的 block 定义，参数以 paths 指向内部字段，暂不支持依赖其他包。umd 包携带 source、可选 css 和 JSON 对象字符串 settings。共享 React 组件使用 adapter 为 react 的入口，可保留 tsx。

[代码物料契约](src/material/code-contract.ts)声明 props、state、writable、events、actions、editorConfig 和 formField。声明后，每个实例的 settings 都要符合属性类型。可写字段必须属于状态，表单字段需要可写的 value 和 onChange。

项目服务从版本锁及安装副本解析出 installedMaterials。页面 imports 从引用元素同步生成，每个名称仅可锁定一个版本。展开后的普通元素不再依赖原 Schema 包。

引用实例的 props 只保留 materialName、materialVersion 和实例配置。传给 OrigamixPage 的 installedMaterials 来自所属项目。resolvePageMaterials 只选取页面所需版本，expandMaterialReferences 在副本上展开 Schema 引用。resolveRuntimePage 生成临时渲染数据，禁止回写 Working 或 Revision。

## 项目 API 目录

[目录与绑定协议](src/project/api-catalog.ts)使用数字版本 1。emptyProjectApi(projectId) 创建修订号为 0 的空目录。isProjectApiDocument 检查服务、环境、操作身份以及方法和路径冲突。isApiRequestReference 验证 apiId 和 HyperValue 绑定。独立契约样例见[患者项目](../server/test/fixtures/patients.ts)。流程节点通过 `apiId` 引用目录。路径、查询、请求头分别绑定 `pathParams`、`queryParams`、`headers`，JSON 使用 `bodyFields` 逐字段绑定或 `bodyParams` 整体绑定。服务可指定 `auth` 和 `responsePolicy`。
