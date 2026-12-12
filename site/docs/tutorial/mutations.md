---
title: 提交与删除
description: 用表单校验成功事件写入数据，用独立弹窗确认删除目标。
---

# 提交与删除

## 提交前核对编号

在「登记表 → 校验成功提交」事件上添加条件判断。绑定全局变量 `records`、`editingId` 和「当前事件 → 业务参数」`payload`。表单成功事件的字段值在 `payload.value` 中。

```js
const { id, name, dept } = payload.value;
if (![id, name, dept].every((v) => String(v ?? '').trim())) return false;
const key = id.trim();
const exists = JSON.parse(records).some((row) => row.id === key);
return editingId ? exists && key === editingId : !exists;
```

假分支保留弹窗和输入。可在登记表上方增加一个文本「登记提示」，把它的 `text` 改为「请填完整，新增编号不能重复，编辑时请保留原编号」。每次打开弹窗时清空该提示。

## 写回并刷新

真分支连接「设置全局变量」，目标 `records`。使用同样三个参数。

```js
const rows = JSON.parse(records);
const { id, name, dept } = payload.value;
const next = { id: id.trim(), name: name.trim(), dept: dept.trim() };
return JSON.stringify(
  editingId
    ? rows.map((row) => (row.id === editingId ? next : row))
    : [...rows, next],
);
```

再依次连接下列节点。先写入、后读取，两步分开配置。

1. 「关闭弹窗抽屉」关闭患者登记。
2. 「设置元素属性」把目标编号的 `value` 设为空，把患者表的 `dataSource` 设为函数 `return JSON.parse(records);`，参数选择最新的全局变量 `records`。
3. 更新操作提示为「已更新，当前显示全部记录」。

## 确认删除

在确认删除弹窗内放文本「待删提示」，保留默认底部按钮。绑定「删除」点击事件，复用[编辑入口](/tutorial/query)的编号存在性判断。假分支提示编号不存在。真分支先将 `deletingId` 设为去掉首尾空格的目标编号，再设置待删提示并打开弹窗。

```js
return '确定要删除 ' + deletingId + ' 吗？';
```

此处参数绑定全局变量 `deletingId`。取消或关闭事件只关闭弹窗。确认事件设置 `records`，绑定 `records` 和 `deletingId`。

```js
return JSON.stringify(
  JSON.parse(records).filter((row) => row.id !== deletingId),
);
```

关闭确认删除弹窗，按上面的刷新步骤恢复全部行。这里删除的是演示记录。工作台侧栏的「删除页面」会移除整个页面，不能用来删除表格行。

下一步按[验收和交付](/tutorial/delivery)检查。
