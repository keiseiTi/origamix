import { Button, Dialog, DialogContent, DialogTitle } from '@origamix/ui';
import type { useApiReview } from './use-api-review';

const actions = {
  edit: '修改',
  addService: '新建服务',
  rename: '重命名',
  copy: '复制',
  import: '导入',
  install: '关联',
  upgrade: '升级',
  remove: '移除副本',
  detach: '解除关联',
  archive: '归档',
};
export const ReviewDialog = ({
  review,
  busy,
  confirm,
  cancel,
}: ReturnType<typeof useApiReview>) => {
  if (!review) return null;
  const { change, preview } = review;
  const label = actions[change.kind];
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!busy && !open) cancel();
      }}
    >
      <DialogContent className='max-h-[85vh] overflow-y-auto sm:max-w-xl'>
        <DialogTitle>核对{label}内容</DialogTitle>
        <p className='text-sm text-muted-foreground'>确认后将保存为修订 {preview.revision}</p>
        {preview.operations.map((op) => (
          <div key={op.apiId} className='space-y-1 border-b pb-3 text-sm'>
            <div className='break-all font-mono'>
              {op.method} {op.path}
            </div>
            <div className='break-words text-muted-foreground'>
              {op.name} · {op.parameters.length} 个参数 · 响应{' '}
              {op.responses.map((r) => r.status).join(' / ')}
            </div>
            {!op.capabilities.execute.supported && (
              <p className='text-destructive'>仅文档 · {op.capabilities.execute.message}</p>
            )}
          </div>
        ))}
        {preview.warnings.map((message, i) => (
          <p key={i} className='break-all text-sm'>
            {message}
          </p>
        ))}
        {preview.blocked && (
          <p role='alert' className='text-sm text-destructive'>
            {preview.blocked}
          </p>
        )}
        <div className='flex justify-end gap-2'>
          <Button disabled={busy} variant='outline' onClick={cancel}>
            返回编辑
          </Button>
          <Button disabled={busy || !!preview.blocked} onClick={confirm}>
            确认{label}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
