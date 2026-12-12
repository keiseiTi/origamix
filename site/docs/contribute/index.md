---
title: 开发与贡献
description: 选择代码入口、运行检查并提交可复现的变更。
---

# 开发与贡献

## 开始改动

1. 阅读仓库根目录和目标包的 `AGENTS.md`。安装依赖后，按[开发环境](/architecture/development)启动对应宿主。
2. 从[整体架构](/architecture/index)定位模块。涉及多个包时，先确认哪个服务拥有写入权、哪些接口和使用说明会变化。
3. 用临时项目复现，记录最小输入、预期结果和实际结果。保留必要的版本与请求标识，移除凭据和个人数据。

## 文档应该写在哪里

| 内容                                   | 位置                   |
| -------------------------------------- | ---------------------- |
| 本机启动、运行方式与阅读路线           | 根 README              |
| 包的依赖、调用示例、接口和验证         | 对应包 README          |
| 跨模块数据流、操作教程与限制           | `site/docs`            |
| 维护边界、必须遵守的写入规则和额外检查 | 离实现最近的 AGENTS.md |

修改导航时同步维护 `_nav.json` 与各目录的 `_meta.json`。新增公开入口时更新[公开 API](/extend/api)及发布包 README。Materials 的发布说明来自 `README.public.md`，模板 README 会随源码交付。

## 提交前

通过 `pnpm hooks:install` 安装 Lefthook。`pnpm exec lefthook run pre-commit` 可以手动检查暂存改动。最后按[验证清单](/contribute/checks)选择需要的集成检查，说明已验证的行为及未覆盖的环境。
