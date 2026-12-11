import { toast } from '@/lib/workbench-toast';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@origamix/ui';
import { useState } from 'react';
import { ApiRequestError } from '@/services/request';
import { downloadProjectZip } from '@/services/project-export';

export const ProjectExportDialog = ({
  projectId,
  name,
  flushEditor,
  onClose,
  onSelectPage,
}: {
  projectId: string;
  name: string;
  flushEditor: () => Promise<void>;
  onClose: () => void;
  onSelectPage: (pageId: string) => void;
}) => {
  const [busy, setBusy] = useState(false);
  const [unsaved, setUnsaved] = useState<{ pageId: string; name: string }[]>([]);

  const download = async () => {
    setBusy(true);
    setUnsaved([]);
    try {
      await flushEditor();
      await downloadProjectZip(projectId);
      onClose();
    } catch (reason) {
      const details =
        reason instanceof ApiRequestError && reason.status === 409 ? reason.details : undefined;
      if (
        details &&
        typeof details === 'object' &&
        'unsavedPages' in details &&
        Array.isArray(details.unsavedPages)
      ) {
        const pages = details.unsavedPages.filter(
          (page: unknown): page is { pageId: string; name: string } =>
            !!page &&
            typeof page === 'object' &&
            'pageId' in page &&
            typeof page.pageId === 'string' &&
            'name' in page &&
            typeof page.name === 'string',
        );
        if (pages.length) {
          setUnsaved(pages);
          return;
        }
      }
      toast.add({
        title: reason instanceof Error ? reason.message : '导出失败，请重试。',
        type: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>导出项目 ZIP</DialogTitle>
        </DialogHeader>
        <p className='text-sm text-muted-foreground'>
          {name} 的源码和已保存页面将打包下载。请先为修改过的页面保存版本。
        </p>
        {unsaved.length > 0 && (
          <ul className='max-h-52 overflow-auto' aria-label='未保存版本的页面'>
            {unsaved.map(({ pageId, name }) => (
              <li key={pageId}>
                <Button
                  variant='ghost'
                  onClick={() => {
                    onClose();
                    onSelectPage(pageId);
                  }}
                >
                  {name}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <DialogClose render={<Button variant='outline' disabled={busy} />}>取消</DialogClose>
          <Button disabled={busy} onClick={() => void download()}>
            {busy ? '正在导出…' : '下载 ZIP'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
