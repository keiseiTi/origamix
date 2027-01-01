import { useState } from 'react';
import { nanoid } from 'nanoid';
import { Button, Input } from '@origamix/ui';
import { Plus } from 'lucide-react';
import type { inspectApiDocument } from '@origamix/api-core';
import { bulkEdit, editService, type Context, type Tab } from './workspace';
type Props = {
  context: Context;
  operations: ReturnType<typeof inspectApiDocument>['operations'];
  linked: Set<string>;
  open: (kind: Tab['kind'], key: string) => void;
  setEditing: (id: string) => void;
};
export const OperationList = ({ context, operations, linked, open, setEditing }: Props) => {
  const { service, archived, view, patch, preview } = context;
  const [newName, setNewName] = useState('');
  const [destination, setDestination] = useState('');
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const filtered = service.operations.filter((entry) => {
    const op = operations.get(entry.pointer)!;
    const { summary, tags, operationId, deprecated } = op.definition;
    return (
      (!view.folder ||
        entry.folder === view.folder ||
        entry.folder.startsWith(view.folder + '/')) &&
      [
        op.method,
        op.path,
        summary,
        tags,
        operationId,
        deprecated ? '已弃用' : '使用中',
        linked.has(entry.operationKey) ? '已关联' : '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(view.query.toLowerCase().trim())
    );
  });
  const toggle = (key: string) =>
    patch({
      selected: view.selected.includes(key)
        ? view.selected.filter((k) => k !== key)
        : [...view.selected, key],
    });
  const reorder = (offset: number) => {
    const change = editService(context);
    const folders = [...service.folders];
    const from = folders.indexOf(view.folder);
    if (from < 0 || from + offset < 0 || from + offset >= folders.length) return;
    folders.splice(from, 1);
    folders.splice(from + offset, 0, view.folder);
    preview({ ...change, folders });
  };
  const createFolder = () => {
    const change = editService(context);
    const parts = newName.trim().split('/');
    change.folders = [
      ...new Set([...service.folders, ...parts.map((_, i) => parts.slice(0, i + 1).join('/'))]),
    ];
    preview(change);
  };
  return (
    <>
      <div className='flex flex-wrap gap-2'>
        <Input
          aria-label='搜索接口'
          className='min-w-36 flex-1'
          placeholder='方法、路径、名称、标签或状态'
          value={view.query}
          onChange={(e) => patch({ query: e.target.value })}
        />
        {!archived && context.access.edit && (
          <Button size='sm' onClick={() => open('operation', 'new:' + nanoid())}>
            <Plus />
            新建接口
          </Button>
        )}
      </div>
      <div className='flex flex-wrap gap-2 text-sm'>
        <select
          className='max-w-full rounded-md border bg-background p-2'
          aria-label='筛选目录'
          value={view.folder}
          onChange={(e) => patch({ folder: e.target.value })}
        >
          <option value=''>全部目录</option>
          {service.folders.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
        {!archived && context.access.edit && (
          <details className='min-w-0 flex-1'>
            <summary className='cursor-pointer py-2'>管理目录</summary>
            <Input
              placeholder='例如 门诊/患者'
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
            <Button size='sm' disabled={!newName.trim()} onClick={createFolder}>
              添加目录
            </Button>
            {view.folder && (
              <div className='mt-2 flex flex-wrap gap-2'>
                <Button
                  size='sm'
                  variant='outline'
                  disabled={service.folders.indexOf(view.folder) <= 0}
                  onClick={() => reorder(-1)}
                >
                  上移目录
                </Button>
                <Button
                  size='sm'
                  variant='outline'
                  disabled={service.folders.at(-1) === view.folder}
                  onClick={() => reorder(1)}
                >
                  下移目录
                </Button>
                <Button
                  size='sm'
                  variant='ghost'
                  disabled={
                    service.operations.some((o) => o.folder === view.folder) ||
                    service.folders.some((f) => f.startsWith(view.folder + '/'))
                  }
                  onClick={() =>
                    preview({
                      ...editService(context),
                      folders: service.folders.filter((f) => f !== view.folder),
                    })
                  }
                >
                  删除空目录
                </Button>
              </div>
            )}
            <p>子目录以 / 分隔。勾选接口后可以批量移动。</p>
          </details>
        )}
      </div>
      <div className='max-h-[52vh] min-w-0 overflow-auto rounded-xl border'>
        {!filtered.length && <p className='p-4 text-sm text-muted-foreground'>没有匹配的接口</p>}
        {['', ...service.folders].map((folder) => {
          const entries = filtered.filter((op) => op.folder === folder);
          if (!entries.length) return null;
          const hidden = collapsed.includes(folder);
          return (
            <div key={folder}>
              <button
                className='sticky top-0 w-full break-all bg-muted px-3 py-2 text-left text-xs font-medium'
                aria-expanded={!hidden}
                onClick={() =>
                  setCollapsed(
                    hidden ? collapsed.filter((f) => f !== folder) : [...collapsed, folder],
                  )
                }
              >
                {hidden ? '▸' : '▾'} {folder || '根目录'} · {entries.length}
              </button>
              {!hidden &&
                entries.map(({ pointer, operationKey: key }) => {
                  const op = operations.get(pointer)!;
                  const title = String(op.definition.summary ?? op.definition.operationId ?? '');
                  return (
                    <div
                      key={key}
                      className='flex flex-wrap items-center gap-2 border-b px-3 py-2 hover:bg-muted/40'
                    >
                      <input
                        type='checkbox'
                        aria-label={'选择 ' + op.method + ' ' + op.path}
                        checked={view.selected.includes(key)}
                        onChange={() => toggle(key)}
                      />
                      <button
                        className='min-w-24 flex-1 break-all text-left text-xs'
                        onClick={() => open('operation', key)}
                      >
                        <span className='font-mono font-semibold text-primary'>{op.method} </span>
                        <span className='font-mono'>{op.path}</span>
                        <span className='block text-muted-foreground'>
                          {title} {linked.has(key) ? ' · 已关联' : ''}
                        </span>
                      </button>
                      {!archived && context.access.edit && (
                        <Button size='sm' variant='ghost' onClick={() => setEditing(key)}>
                          Mock 场景
                        </Button>
                      )}
                    </div>
                  );
                })}
            </div>
          );
        })}
      </div>
      <div className='flex flex-wrap items-center gap-2 text-xs'>
        <Button
          size='sm'
          variant='outline'
          onClick={() => patch({ selected: filtered.map((o) => o.operationKey) })}
        >
          全选结果
        </Button>
        {!!view.selected.length && (
          <>
            <Button size='sm' variant='ghost' onClick={() => patch({ selected: [] })}>
              清除 {view.selected.length} 项
            </Button>
            {!archived && context.access.edit && (
              <>
                <select
                  aria-label='批量移动到'
                  className='max-w-full rounded border bg-background p-2'
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                >
                  <option value=''>根目录</option>
                  {service.folders.map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
                <Button
                  size='sm'
                  variant='outline'
                  onClick={() => preview(bulkEdit(context, destination, false))}
                >
                  移动
                </Button>
                <Button
                  size='sm'
                  variant='ghost'
                  onClick={() => preview(bulkEdit(context, '', true))}
                >
                  删除所选
                </Button>
              </>
            )}
          </>
        )}
      </div>
    </>
  );
};
