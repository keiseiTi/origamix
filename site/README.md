# Origamix 官网与文档

站点使用 Rspress。用户手册和架构说明都在 `docs/`。

## 安装与启动

从仓库根目录执行：

```sh
pnpm install --frozen-lockfile
pnpm site
pnpm site:build
pnpm --filter @origamix/site preview
```

## API 与用法

使用 `pnpm site` 打开文档，修改页面后检查热更新。准备公共库后，用 `pnpm docs:check` 检查文档引用和导入。

## 内容与主题

- `docs/index.md`：首页概览，正文由主题的 `Content` 插槽渲染。
- `docs/_nav.json`：顶部导航及子菜单。
- `docs/intro/`：定位、工作方式与当前限制。
- `docs/start/`：环境、源码启动、首次使用与生成项目运行。
- `docs/guide/`：编辑、预览、版本、应用与排错。
- `docs/tutorial/`：患者管理实战。
- `docs/extend/`：公开 API、物料和编辑插件。
- `docs/architecture/`：核心链路、包分工与开发环境。
- `docs/contribute/`：贡献流程、验证和发布。
- 各组 `_meta.json`：侧边导航顺序和中文标签。
- `theme/index.tsx`、`theme/index.css`：首页正文插槽和深浅色主题。
- `rspress.config.ts`：站点语言、品牌与仓库链接。

更新产品能力和命令前对照仓库及包 README，保持草稿、保存版本和应用三个动作的区别。不要将开发代理描述成生产远程部署。

修改后检查链接、导航、搜索、代码块以及浅色、深色与手机布局；构建能验证文档解析和静态产物，不替代交互检查。
