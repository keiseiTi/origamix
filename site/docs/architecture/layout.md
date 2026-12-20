---
title: 项目布局契约
description: 项目清单配置、服务端保存和模板布局渲染的职责。
---

# 项目布局契约

布局配置保存在项目清单中。修改菜单、首页或导航时，在布局页单独保存。

- Shared 的 project-shell.ts 定义 shell 与设置协议，校验菜单父级、循环、Logo 和页面引用。
- 项目设置服务基于最新清单应用提交的配置字段并校验页面引用。Desktop 在项目队列和独占租约内检查文件写入冲突并原子更新清单，Web 在 MySQL 事务内更新。项目有活动的页面 Agent Run 时，配置变更会被拒绝。
- App 在布局视图用表单草稿预览应用，在对话视图使用已保存配置。布局左侧展示配置示意。用户显式保存后才生效。示例菜单仅存在于设置界面。
- Template 读取同一清单，用 Ant Design 的 Layout 和 Menu 渲染应用外壳。链接和跳转由模板路由提供。
- 首页映射到根路径；未知路由保留地址并渲染配置的 404。standalonePageIds 控制页面是否使用布局，关闭全局布局后使用第一个可用页面、默认 404、Browser 路由与根前缀。
- 页面内容单独编辑、保存和应用。页面预览读取当前 Working，完整路由在生成项目中运行。

清单中的 shell、layout 和 routing 均为必填。布局配置通过 `POST /api/v1/projects/settings/update` 显式保存。

## 项目 Agent

项目对话以项目为作用域。Server 在 SQLite 或 MySQL 中记录 Run 的用户消息、答复和执行状态，同一会话的 Run 构成对话历史。页面 Agent 继续以单页为作用域，页面草稿与 Revision 由原有服务管理。

| 能力                       | 责任方                         | 执行规则                                                                     |
| -------------------------- | ------------------------------ | ---------------------------------------------------------------------------- |
| 查询页面、菜单、路由和布局 | 项目 Agent                     | 读取已保存配置，返回答复和导航建议                                           |
| 创建空白页面               | 项目 Agent 调用 ProjectService | 目标明确时可创建，同名或路由冲突时先澄清                                     |
| 添加或替换页面内容         | 项目 Agent 委派页面 Agent      | 目标或追加与替换的意图有歧义时先澄清，结果进入 Working，由用户预览并显式保存 |
| 删除整个页面               | ProjectService                 | 先确定目标和引用影响，用户确认后由 Server 重新校验并执行                     |
| 修改菜单、首页和布局       | 布局配置表单                   | 用户在表单中修改并显式保存                                                   |

项目 Agent 通过 `get_project_overview` 和 `resolve_page` 查询项目，使用 `create_page`、`run_page_agent` 或 `submit_project_plan` 提交步骤。Server 校验页面归属和依赖后依次执行。删除步骤通过 `request_page_deletion` 或混合计划提出。Server 在删除节点暂停，只有通过 `runs/decide` 确认后才执行。确认绑定项目、Run、操作和清单快照。项目配置变化时需要重新核对。

创建步骤使用由项目 Run 和步骤派生的页面 ID。页面修改复用已有 Page Agent Run，使用步骤的请求标识找回已提交的子 Run。步骤和回执都写入项目 Run。页面创建完成后的失败会保留空白页，继续时从尚未完成的步骤执行。页面 Agent 只写 Working，项目会话根据匹配的 Revision 展示保存状态。

App 通过 `/api/v1/projects/agent/runs/start` 提交消息，用同一请求标识查询 `runs/get`。会话通过 `conversations/list` 和 `conversations/get` 恢复。Server 校验项目作用域，重复提交同一请求时返回原记录。服务进程退出后，留在运行中的记录会恢复为「已中断」，由用户通过 `runs/resume` 继续执行或提交澄清。

布局表单在当前标签保存临时草稿。用户保存配置时，ProjectService 校验项目、清单基线和页面引用，再提交设置。

项目和页面 Agent 共用 `agent_conversations` 和 `agent_messages`，通过会话的 `scope` 区分。各自的运行记录存放在 `project_agent_runs` 和 `page_agent_runs`。项目任务的步骤及关联页面回执存放在 `project_agent_steps`。桌面 SQLite 和 Web MySQL 均使用 v1 结构。新空库直接初始化，已有数据库须通过版本和结构校验。
