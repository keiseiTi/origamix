import { useBackendServices } from '@/services/context';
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

import { useState, useRef, useEffect } from 'react';
import { ApiRequestError } from '@/services/request';

export const ProjectExportDialog = ({
  exportsZip,
  projectId,
  name,
  flushEditor,
  onClose,
  onSelectPage,
}: {
  exportsZip: boolean;
  projectId: string;
  name: string;
  flushEditor: () => Promise<void>;
  onClose: () => void;
  onSelectPage: (pageId: string) => void;
}) => {
  const { projectsService, schemaService, downloadProjectZip } = useBackendServices();
  const [busy, setBusy] = useState(false);
  const [unsaved, setUnsaved] = useState<{ pageId: string; name: string }[]>([]);

  const [report, setReport] = useState<{ id: string; name: string; issues: string[] }[]>();
  const [failure, setFailure] = useState('');
  const [attempt, setAttempt] = useState(0);
  const flush = useRef(flushEditor);
  useEffect(() => {
    flush.current = flushEditor;
  }, [flushEditor]);
  useEffect(() => {
    let active = true;
    const inspect = async () => {
      await flush.current();
      if (!active) return;
      const [pages] = await Promise.all([
        projectsService.pages(projectId),
        projectsService.settings(projectId),
        projectsService.stack(projectId),
      ]);
      const rows = [];
      for (const { id, name } of pages) {
        if (!active) return;
        try {
          const { issues } = await schemaService.delivery(projectId, id);
          rows.push({ id, name, issues });
        } catch (e) {
          rows.push({ id, name, issues: [e instanceof Error ? e.message : '页面校验失败'] });
        }
      }
      if (active) setReport(rows);
    };
    void inspect().catch((e) => {
      if (active) setFailure(e instanceof Error ? e.message : '无法核对项目配置');
    });
    return () => {
      active = false;
    };
  }, [projectId, attempt, projectsService, schemaService]);
  const blocked = report?.filter((row) => row.issues.length).length;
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
          <DialogTitle>{exportsZip ? '导出项目 ZIP' : '项目交付检查'}</DialogTitle>
        </DialogHeader>
        <p className='text-sm text-muted-foreground'>
          {name} ·{' '}
          {exportsZip
            ? '检查通过后，下载已保存的项目源码。'
            : '检查草稿、保存版本和项目文件，点击页面处理问题。'}
        </p>
        {failure ? (
          <p role='alert'>{failure}</p>
        ) : !report ? (
          <p role='status'>正在检查项目配置、物料与页面引用…</p>
        ) : (
          <>
            <p role='status' className='text-sm'>
              {report.length
                ? report.length + ' 个页面 · ' + blocked + ' 个待处理'
                : '项目没有页面，请先创建页面。'}
            </p>
            <ul aria-label='页面交付状态' className='max-h-[40dvh] overflow-auto text-sm'>
              {report.map((row) => (
                <li key={row.id} className='border-b border-border py-2'>
                  <Button
                    variant='ghost'
                    disabled={busy}
                    onClick={() => {
                      onClose();
                      onSelectPage(row.id);
                    }}
                  >
                    {row.name}
                  </Button>
                  <span
                    className={
                      row.issues.length ? 'break-all text-destructive' : 'text-muted-foreground'
                    }
                  >
                    {row.issues.join(' · ') || '通过'}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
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
          <Button
            variant='outline'
            disabled={busy || (!report && !failure)}
            onClick={() => {
              setFailure('');
              setReport(undefined);
              setUnsaved([]);
              setAttempt((v) => v + 1);
            }}
          >
            重新检查
          </Button>
          {exportsZip && (
            <Button
              disabled={busy || !report?.length || blocked !== 0 || !!unsaved.length}
              onClick={() => void download()}
            >
              {busy ? '正在导出…' : '下载 ZIP'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
