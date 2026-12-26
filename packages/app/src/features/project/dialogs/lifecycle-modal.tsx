import { useBackendServices } from '@/services/context';
import { PageDeletionWarning } from '@/components/page-deletion-warning';

import { toast } from '@/lib/workbench-toast';
import { workbenchHost } from '@/lib/workbench-host';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  Input,
} from '@origamix/ui';

import { useEffect, useState } from 'react';

export type LifecycleTarget =
  | { kind: 'rename-project'; id: string; name: string }
  | { kind: 'delete-project'; id: string; name: string }
  | { kind: 'rename-page'; projectId: string; id: string; name: string }
  | { kind: 'delete-page'; projectId: string; id: string; name: string };

export const LifecycleModal = ({
  target,
  onClose,
  onConfirm,
}: {
  target: LifecycleTarget | null;
  onClose: () => void;
  onConfirm: (target: LifecycleTarget, name?: string) => Promise<void>;
}): React.JSX.Element => {
  const { projectsService } = useBackendServices();
  const [name, setName] = useState(target?.name ?? '');
  const [submitting, setSubmitting] = useState(false);
  const web = workbenchHost() === 'web';
  const removing = target?.kind === 'delete-project' && !web;
  const deleting = target?.kind.startsWith('delete') === true;
  const project = target?.kind.endsWith('project') === true;

  const [check, setCheck] = useState<'checking' | 'ready' | { error: string }>('checking');
  const [attempt, setAttempt] = useState(0);
  const page = target?.kind === 'delete-page' ? target : undefined;
  useEffect(() => {
    if (!page) return;
    let active = true;
    void projectsService.checkPageDeletion(page.projectId, page.id).then(
      () => {
        if (active) setCheck('ready');
      },
      (reason: unknown) => {
        if (active)
          setCheck({ error: reason instanceof Error ? reason.message : '删除检查失败，请重试' });
      },
    );
    return () => {
      active = false;
    };
  }, [page, attempt, projectsService]);

  const submit = async (): Promise<void> => {
    if (!target || submitting || (page && check !== 'ready')) return;
    if (!deleting && !name.trim()) {
      toast.add({ title: '名称不能为空', type: 'error' });
      return;
    }
    setSubmitting(true);
    try {
      await onConfirm(target, deleting ? undefined : name.trim());
      onClose();
    } catch (reason) {
      toast.add({
        title: reason instanceof Error ? reason.message : '操作失败，请重试',
        type: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          className='grid gap-4'
        >
          <DialogHeader>
            <DialogTitle>
              {deleting
                ? `${removing ? '移除' : '删除'}${project ? '项目' : '页面'}`
                : `修改${project ? '项目' : '页面'}名称`}
            </DialogTitle>
          </DialogHeader>
          {page ? (
            <div className='grid gap-2 wrap-break-word'>
              <p>确定删除“{page.name}”吗？</p>
              <PageDeletionWarning />
              {check === 'checking' && <p role='status'>正在检查页面引用和删除风险…</p>}
              {typeof check === 'object' && (
                <div className='grid justify-items-start gap-2'>
                  <p role='alert' className='text-sm text-destructive'>
                    {check.error}
                  </p>
                  <Button
                    type='button'
                    variant='outline'
                    onClick={() => {
                      setCheck('checking');
                      setAttempt((value) => value + 1);
                    }}
                  >
                    重新检查
                  </Button>
                </div>
              )}
            </div>
          ) : deleting ? (
            <p className='text-sm text-zinc-700 dark:text-zinc-300'>
              {web
                ? `确定删除“${target?.name}”及其编辑记录吗？此操作无法恢复。`
                : `确定从工作台移除“${target?.name}”吗？本地项目目录会保留，工作台中的对话记录将移除。`}
            </p>
          ) : (
            <Field>
              <FieldLabel htmlFor='lifecycleName'>{project ? '项目名称' : '页面名称'}</FieldLabel>
              <Input
                id='lifecycleName'
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoFocus
                required
              />
              <p
                hidden={workbenchHost() === 'web'}
                className='text-xs text-zinc-400 dark:text-zinc-500'
              >
                不会修改磁盘中的{project ? '项目文件夹' : '页面路径'}。
              </p>
            </Field>
          )}
          <DialogFooter>
            <DialogClose render={<Button variant='outline' type='button' />}>取消</DialogClose>
            <Button
              type='submit'
              variant={deleting ? 'destructive' : 'default'}
              disabled={submitting || (!!page && check !== 'ready')}
            >
              {submitting ? '处理中…' : removing ? '移除' : deleting ? '删除' : '保存'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
