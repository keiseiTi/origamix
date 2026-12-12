---
title: 查询和回填
description: 把完整记录与表格显示结果分开，按编号定位要修改的行。
---

# 查询和回填

打开[上一步](/tutorial/index)的页面。在大纲里点击元素下的事件，进入逻辑视图。每条流程都从「开始」接出。表格数据由「设置元素属性」写入。以下代码都粘贴到对应字段的**函数体**。参数在函数弹窗中选择来源并改名，具体操作见[函数配置](/guide/flow-editor)。

## 初始化表格

选择患者表的「初始化」事件，连接「设置元素属性」，目标为患者表，属性选数据行 `dataSource`。把来源「全局变量 records」命名为 `records`。

```js
return JSON.parse(records);
```

进入预览应看到两条记录。若有两行空白，检查表格列的 `dataIndex` 是否分别为 `id`、`name`、`dept`。

## 查询

在「查询」的点击事件中设置同一个属性。保留 `records` 参数，再选「目标编号 → 当前值」命名为 `keyword`。

```js
const id = String(keyword ?? '').trim();
const rows = JSON.parse(records);
return id ? rows.filter((row) => row.id === id) : rows;
```

输入 P002 应显示一行，输入 P999 为空表。清空后再查应恢复两行。不要用筛选结果覆盖 `records`，否则后续修改可能丢失未显示的行。

## 准备登记表单

在患者登记弹窗关闭默认底部按钮。放一个表单容器「登记表」，添加三个必填输入框，表单字段依次填 `id`、`name` 和 `dept`。在表单内放「提交」按钮，将「提交方式」选为「提交表单」。弹窗的取消或关闭事件连接「关闭弹窗抽屉」，目标选患者登记。

### 新增入口

「新增」点击后，先将全局变量 `editingId` 设为空字符串，再用「打开弹窗抽屉」打开患者登记。表单会在弹窗打开后统一填充。

### 编辑入口

给「编辑」的点击事件接入「条件判断」。与查询一样绑定 `records` 和 `keyword`。

```js
return JSON.parse(records).some(
  (row) => row.id === String(keyword ?? '').trim(),
);
```

假分支将操作提示的 `text` 改为「请先输入已存在的编号」。真分支依次执行以下动作。

1. 设置全局变量 `editingId`，绑定 `keyword`，函数体填 `return String(keyword).trim();`。
2. 打开患者登记。

### 弹窗打开后填充表单

登记表可能在弹窗第一次打开时才挂载。选择「患者登记 → 可见状态改变完成」，接一个条件判断，参数 `payload` 选择「当前事件 → 业务参数」，函数体填 `return payload.open === true;`。关闭时不做处理。

真分支添加「触发元素方法」，选择登记表的 `setFieldsValue`。参数函数绑定全局变量 `records` 和 `editingId`。新增时清空上次的字段值，编辑时按编号回填。

```js
if (!editingId) return { id: '', name: '', dept: '' };
return JSON.parse(records).find((row) => row.id === editingId);
```

在预览中输入 P002，点击编辑，登记表应显示示例乙。关闭后点新增，表单应为空。下一步完成[提交与删除](/tutorial/mutations)。
