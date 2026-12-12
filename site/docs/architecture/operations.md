---
title: Operation 与原子提交
description: 追踪一批类型化编辑如何通过校验并更新页面。
---

# Operation 与原子提交

编辑器把引擎快照中的差异转换为操作。页面 Agent 通过终态工具提交操作。两条路径都在 Server 的 `schema/schema-service.ts` 汇合，页面串行队列由该服务持有。

## 一个最小请求

可视化编辑的 `POST /api/v1/pages/working-operations/apply` 请求示例如下。元素和版本必须来自当前页面，下面假定该输入框已经存在。

```json
{
  "projectId": "project_example",
  "pageId": "page_example",
  "baseWorkingVersion": 7,
  "operations": [
    {
      "operation": "updateElementProps",
      "elementId": "input_12345678",
      "set": { "placeholder": "按患者编号查询" }
    }
  ]
}
```

## 在队列内验证

1. Server 解析目标页面，在页面队列内恢复并读取 Working。若当前版本已变为 8，拒绝基于 7 的批次。
2. `working-operations.ts` 调用操作引擎按序生成候选页面。检查布局引用、属性、物料及流程。Agent 修改的流程须满足可执行性要求，编辑器可保留未完成的配置。
3. 任意操作失败，整批不写入。根据错误中的路径和可用的操作索引定位问题。不要移除失败项后自动重发剩余操作。
4. `working-draft.ts` 准备内容哈希、版本及可选的 Agent 提交回执。Schema 服务负责持久化顺序，内容未变时沿用原草稿。

只改一个事件时使用 `setElementEventBinding` 或 `removeElementEventBinding`。`setElementBindings` 会替换整张绑定表。撤销产生新的草稿提交，历史版本仍由[保存与恢复](/architecture/working)管理。
