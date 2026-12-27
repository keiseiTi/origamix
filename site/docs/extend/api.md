---
title: 公开 API
description: 列出发布包的可导入路径及各入口的常用导出。
---

# 公开 API

## 在 React 应用里使用

生成项目已经声明依赖。在自建项目中，请使用与项目清单匹配的发布版本，并检查 React 19、Ant Design 6 与 lucide-react 的 peer 依赖。以下示例启用了 TypeScript JSON 导入，`schema.json` 来自已应用或已导出的页面。

```tsx
import { isPageSchema, validatePage } from '@origamix/shared';
import { OrigamixPage } from '@origamix/runtime';
import materials from '@origamix/materials/antd';
import schema from './schema.json';

export const PatientPage = () => {
  if (!isPageSchema(schema)) {
    const result = validatePage(schema);
    return (
      <p role="alert">
        页面配置无效，语义错误数为 {result.semanticErrors.length}
      </p>
    );
  }
  return <OrigamixPage schema={schema} materials={materials} />;
};
```

含引用物料的页面需向 `OrigamixPage` 传入当前项目的 `installedMaterials`。使用 `@origamix/shared` 的 `resolvePageMaterials(schema, installedMaterials)` 可选出所需版本。页面结构校验不能确认物料全部安装。排查空白页面时，先核对物料集版本，再检查未知物料、样式扫描路径和渲染诊断。

## 应用生命周期

用 `createOrigamixApp` 创建应用，在路由启动前等待 `initialize()`。通过 `OrigamixAppProvider` 包裹页面，配合 `useOrigamixApp` 和 `useAppVariable` 读取当前会话。在退出项目时调用 `dispose()`。Shared 的 `authenticatedHomePage` 和 `applicationAccess` 分别用于选择认证首页与判定访问权限。

## 发布入口

下表逐项对应打包时采用的 exports。每行列出常用导出，完整签名以包内声明文件为准。

| 模块                                  | 常用导出                                                                                     | 用途                         |
| ------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------- |
| `@origamix/shared`                    | `isPageSchema`、`validatePage`、`SCHEMA_VERSION`                                             | 数据协议与纯校验             |
| `@origamix/runtime`                   | `OrigamixPage`、`DesignRenderer`、`PageNavigationProvider`                                   | 运行、设计渲染和受限页面导航 |
| `@origamix/materials/antd`            | `default`、`RuntimeProvider`、`materialSet`                                                  | 注册页面组件，接入主题       |
| `@origamix/materials/antd/manifest`   | `antdMaterialManifest`、`getAntdMaterialManifests`、`describeAntdBlocks`、`prepareAntdBlock` | 读取纯数据物料定义           |
| `@origamix/materials/antd/validation` | `validateAntdMaterialProps`、`validateAntdMaterialSemantics`                                 | 校验属性和物料关系           |
| `@origamix/materials/antd/layout`     | `ApplicationShell`、`LayoutIcon`                                                             | 构建应用外壳和菜单           |

在仓库中运行 `pnpm build:libs` 后执行 `pnpm docs:check`，核对发布入口、表中导出和文档示例的导入。发布前还需[安装实际归档验证](/contribute/checks)。
