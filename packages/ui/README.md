# @origamix/ui

App、Editor 和物料属性面板共用的工作区 UI 包。组件基于 shadcn/ui 和 Base UI，使用 Tailwind v4。

## 安装与启动

工作区内引入组件并加载样式。修改后在 App 中打开一个带弹窗的界面，检查焦点和两种主题。

## API 与用法

从 `@origamix/ui` 导入组件，样式通过单独的 CSS 入口启用。

[使用示例](#怎么用) · [通知](#通知) · [添加组件](#加组件)

## 怎么用

在使用它的包里声明 `"@origamix/ui": "workspace:*"`。组件和 `cn` 都从 [包入口](src/components/index.ts) 导入。

```tsx
import { Button, cn } from '@origamix/ui';
```

在应用的 CSS 入口引入 Tailwind 和 UI 样式。UI 样式已经包含组件目录的扫描配置。

```css
@import 'tailwindcss';
@import '@origamix/ui/styles.css';
```

在 `<html>` 上加 `origamix-ui`，深色主题再加 `dark`。这样挂到 `body` 的弹窗和下拉菜单也能用同一套主题。iframe 里的文档需要单独引入样式、设置类名。

## 通知

应用创建通知管理器并传给 `Toaster`，之后可调用该管理器的 `add`。

```tsx
import { Button, Toaster, createToastManager } from '@origamix/ui';

const toast = createToastManager();

const App = () => (
  <Toaster toastManager={toast}>
    <Button onClick={() => toast.add({ title: '已保存', type: 'success' })}>显示通知</Button>
  </Toaster>
);
```

## 加组件

从仓库根目录执行，把 `<component>` 换成组件名。

```sh
pnpm --filter @origamix/ui exec shadcn add <component>
```

生成后补上 [根入口导出](src/components/index.ts)。包内用相对路径导入，其他包从 `@origamix/ui` 导入。

```sh
pnpm --filter @origamix/ui lint
pnpm --filter @origamix/ui typecheck
pnpm --filter @origamix/ui build
```

维护约定见 [AGENTS.md](AGENTS.md)。

## 验证

从仓库根目录运行 `pnpm --filter @origamix/ui build` 和 `pnpm check`。在使用方检查键盘操作、浮层焦点恢复与深浅主题。
