import { materialKey, type MaterialPackage, type MaterialSummary } from '@origamix/shared';
import { Button } from '@origamix/ui';
import { Boxes, Download, Trash2 } from 'lucide-react';
import type { MaterialSource } from './catalog-view';
import { useWorkbench } from '@/store/workbench';

const download = (item: MaterialPackage) => {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(item, null, 2)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = materialKey(item) + '.json';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

interface CardProps {
  summary: MaterialSummary;
  item?: MaterialPackage;
  source: MaterialSource;
  isInstalled: boolean;
  busy: boolean;
  canInstall: boolean;
  onInspect: () => void;
  onInstall: (item: MaterialPackage) => void;
  onEdit: (item: MaterialPackage) => void;
  onRemove: (item: MaterialPackage) => void;
}

export const MaterialCard = ({
  summary,
  item,
  source,
  isInstalled,
  busy,
  canInstall,
  onInspect,
  onInstall,
  onEdit,
  onRemove,
}: CardProps) => {
  const { workspace } = useWorkbench();
  const key = materialKey(summary);
  const builtin = source === 'builtin';
  return (
    <article className='flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4'>
      <div className='flex items-center gap-2'>
        <Boxes size={18} />
        <strong className='truncate'>{summary.title}</strong>
        <span className='ml-auto rounded bg-muted px-2 py-1 text-xs'>
          {summary.kind === 'schema' ? 'Schema' : 'UMD'}
        </span>
      </div>
      <code className='truncate text-xs text-muted-foreground'>{key}</code>
      <p className='text-xs text-muted-foreground'>
        {builtin
          ? '内置物料'
          : source === 'installed'
            ? '项目副本'
            : workspace.kind === 'local'
              ? '本地库'
              : workspace.kind === 'cloud'
                ? '账号资产'
                : '我的物料'}
        {summary.origin === 'agent'
          ? ' · AI 生成'
          : summary.origin === 'upload'
            ? ' · 用户导入'
            : summary.origin === 'project'
              ? ' · 项目提取'
              : ''}
      </p>
      <p className='flex-1 text-sm break-words'>{summary.description}</p>
      {!item ? (
        <Button size='sm' variant='outline' disabled={busy} onClick={onInspect}>
          查看版本与操作
        </Button>
      ) : (
        <>
          {!builtin && (
            <details className='min-w-0 text-sm'>
              <summary>
                {item.kind === 'schema'
                  ? '查看 Schema'
                  : item.tsx
                    ? '审查项目 TSX 源码'
                    : '审查 UMD 源码'}
              </summary>
              <pre className='max-h-60 overflow-auto'>
                {item.kind === 'schema'
                  ? JSON.stringify(item.block, null, 2)
                  : (item.tsx ?? item.source)}
              </pre>
            </details>
          )}
          <div className='flex items-center gap-2'>
            {builtin ? (
              <span className='text-xs text-muted-foreground'>内置 · 全部项目可用</span>
            ) : (
              <Button
                size='sm'
                disabled={busy || !canInstall || isInstalled}
                onClick={() => {
                  if (
                    item.kind === 'umd' &&
                    item.tsx &&
                    !window.confirm(
                      '已审查 ' + key + ' 的 TSX 源码？安装后独立项目将直接运行此代码。',
                    )
                  )
                    return;
                  onInstall(item);
                }}
              >
                {isInstalled ? '已安装' : '安装到项目'}
              </Button>
            )}
            {!builtin && (
              <Button variant='ghost' size='sm' disabled={busy} onClick={() => onEdit(item)}>
                编辑新版
              </Button>
            )}
            <Button
              className='ml-auto'
              size='icon-sm'
              variant='ghost'
              aria-label={'下载 ' + key}
              onClick={() => download(item)}
            >
              <Download />
            </Button>
            {source === 'published' && (
              <Button
                size='icon-sm'
                variant='ghost'
                disabled={busy}
                aria-label={'删除 ' + key}
                onClick={() => {
                  if (window.confirm('从中心删除 ' + key + '？已安装的项目不受影响。'))
                    onRemove(item);
                }}
              >
                <Trash2 />
              </Button>
            )}
          </div>
        </>
      )}
    </article>
  );
};
