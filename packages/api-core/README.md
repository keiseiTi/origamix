# @origamix/api-core

App 和 Server 共用的私有设计期包。只接收数据，不读文件，不发请求。面向 Runtime 的产物是 Shared 定义的执行清单。App 和 Server 调用 `compileInstallation(snapshot)` 复核应用副本，分别取得编辑器绑定和执行清单。Runtime 和独立应用不依赖本包。

## 从患者分页开始

先看[两版患者输入和预期产物](../server/test/fixtures/api-center/pagination.ts)，再看[编译入口](src/compile.ts)。调用方负责文档来源、稳定身份和宿主能力。

```ts
import { compileApiSnapshot, checkApiBindings, compareApiSnapshots } from '@origamix/api-core';

const preview = await compileApiSnapshot(draft, host);
const changes = compareApiSnapshots(installed, preview.snapshot);
const issues = checkApiBindings(preview.bindings, usages);
```

1. 手里有 JSON 或 YAML 文本时，用 `parseApiDocument(text)`。已有对象时用 `inspectApiDocument(document)`。返回操作索引、模型位置和未导入路径的诊断，用于选择及分配身份。JSON Pointer 定位原文，身份由宿主保存。
2. `draft` 使用 Shared 快照的结构，省去操作的 `contractDigest` 和 `modelIds`。`host.debug` 和 `host.execute` 分别声明 `methods`、`encodings` 和 `queryString`。传入已选范围的文档，编译器保留该输入，安装前的裁剪由宿主负责。
3. `snapshot` 补全依赖，`bindings` 供编辑器展示，`manifest` 只含可执行操作。`diagnostics` 给出受影响的接口和原文位置。无法解析整份输入或身份映射错误时抛出 `ApiDocumentError`。
4. 比较两个应用快照时按 `apiId` 匹配。检查流程时提供节点位置、属性和使用的响应字段，字段路径从提取后的 `result.data` 开始。

[引用与摘要](src/dependencies.ts)处理本地引用和递归。[参数](src/parameters.ts)合并路径与操作定义。[正文与响应](src/media.ts)逐个检查媒体类型。[字段](src/fields.ts)只展开对象路径，在数组和递归边界停止。

工作区直接使用 TypeScript 入口。先在仓库根目录执行 `pnpm --filter @origamix/shared build`，再执行 `pnpm --filter @origamix/api-core test`。`pnpm check` 另行验证浏览器构建、依赖边界和两个宿主的一致性。

## 响应样例

`responseSamples(document, pointer)` 按操作定位响应。`generate('example', 200, 'application/json')` 读取规范示例，将来源换成 `'model'` 可按模型生成。调用 `check(outcome)` 复核状态码、媒体类型与常用结构约束。场景存储和敏感值检查由服务端负责，运行应用无需引入这个包。

## 导入与导出

`planImport(service, text, sourceName)` 比较已接受来源、本地编辑和传入内容。`mergeImport(service, change)` 按明确选择合并，复核未选择操作的依赖。服务端负责稳定标识和提交确认。相同方法、路径在不同服务中彼此独立。

`convertDocument(document, options)` 生成目标版本与损失提示。目标无法表达时抛出带位置的错误。`serializeDocument(document, format)` 输出 JSON 或 YAML 并回读核对。服务端另用独立校验器复核，原生资产包的授权、场景和身份重建留在服务端。
