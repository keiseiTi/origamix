import { useEffect, useState } from 'react';
import { isProjectAgentRunList, type ProjectAgentRun } from '@origamix/shared';
import {
  Button,
  Input,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@origamix/ui';
import { request } from '@/services/request';
import { endpoint } from './use-project-history';

const labels = {
  running: '执行中',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
  interrupted: '已中断',
  awaiting_confirmation: '待确认',
  awaiting_clarification: '待补充',
  pending: '待执行',
};
const actions = { create_page: '创建页面', run_page_agent: '页面任务', delete_page: '删除页面' };
type Cursor = Pick<ProjectAgentRun, 'createdAt' | 'runId'>;
type Props = { projectId: string; onOpenPage: (id: string) => void };

const RunList = ({ projectId, onOpenPage }: Props) => {
  const [rows, setRows] = useState<ProjectAgentRun[]>([]);
  const [query, setQuery] = useState('');
  const [problems, setProblems] = useState(false);
  const [page, setPage] = useState<{ before?: Cursor }>({});
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    void request(
      endpoint + '/runs/list',
      { projectId, ...page },
      isProjectAgentRunList,
      controller.signal,
    )
      .then((items) => {
        if (controller.signal.aborted) return;
        const recent = items.slice(-20).reverse();
        setRows((prev) => (page.before ? [...prev, ...recent] : recent));
        setMore(items.length > 20);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('读取运行历史失败，请重试。');
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [projectId, page]);
  const load = (before?: Cursor) => {
    setBusy(true);
    setError('');
    setPage({ before });
  };
  const filtered = rows.filter(
    (run) =>
      (!problems || !['completed', 'running'].includes(run.status)) &&
      [
        run.message,
        run.runId,
        run.error,
        labels[run.status],
        ...run.steps.flatMap((s) => [s.receipt?.pageId, s.receipt?.pageRunId, s.errorCode]),
      ]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const last = rows.at(-1);
  return (
    <>
      <div className='flex flex-wrap gap-2'>
        <Input
          className='min-w-32 flex-1'
          value={query}
          aria-label='搜索已加载记录'
          placeholder='搜索已加载的消息、状态或 ID'
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button
          variant={problems ? 'default' : 'outline'}
          aria-pressed={problems}
          onClick={() => setProblems(!problems)}
        >
          待处理或异常
        </Button>
        <Button variant='outline' disabled={busy} onClick={() => load()}>
          刷新
        </Button>
      </div>
      <div className='min-h-0 space-y-2 overflow-auto text-sm'>
        {filtered.map((run) => (
          <details key={run.runId} className='rounded-md border border-border p-3'>
            <summary className='cursor-pointer break-all focus-visible:outline-primary'>
              {labels[run.status]} · {new Date(run.createdAt).toLocaleString()} · {run.message}
            </summary>
            <p className='my-2 break-all text-xs text-muted-foreground'>
              运行 {run.runId} · 更新于 {new Date(run.updatedAt).toLocaleString()}
            </p>
            {run.error && <p className='text-destructive'>{run.error}</p>}
            {run.result && <p className='whitespace-pre-wrap break-words'>{run.result.text}</p>}
            <ol>
              {run.steps.map((step) => {
                const r = step.receipt;
                return (
                  <li key={step.stepId} className='mt-2 break-all border-t border-border pt-2'>
                    {actions[step.kind]} · {labels[step.status]} {step.errorCode} {step.message}
                    {r && (
                      <p className='text-xs text-muted-foreground'>
                        {r.pageId} {r.pageRunId}{' '}
                        {r.workingVersion !== undefined ? 'v' + r.workingVersion : ''}{' '}
                        {r.saveState &&
                          { draft: '草稿待保存', saved: '已保存', review: '需要核对' }[r.saveState]}
                        {step.kind !== 'delete_page' && (
                          <Button size='sm' variant='ghost' onClick={() => onOpenPage(r.pageId)}>
                            打开页面
                          </Button>
                        )}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
          </details>
        ))}
        {busy ? (
          <p role='status'>加载中…</p>
        ) : error ? (
          <p role='alert'>
            {error}
            <Button variant='outline' onClick={() => load(page.before)}>
              重试
            </Button>
          </p>
        ) : (
          <>
            {!filtered.length && <p>已加载的记录中没有匹配项</p>}
            {more && last && (
              <Button
                variant='outline'
                onClick={() => load({ createdAt: last.createdAt, runId: last.runId })}
              >
                加载更早运行
              </Button>
            )}
          </>
        )}
      </div>
    </>
  );
};

export const ProjectRunHistory = ({ projectId, onOpenPage }: Props) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size='sm' variant='ghost' onClick={() => setOpen(true)}>
        运行历史
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className='flex max-h-[82dvh] flex-col sm:max-w-2xl'>
          <DialogHeader>
            <DialogTitle>项目运行历史</DialogTitle>
            <DialogDescription>
              按创建时间汇总本项目所有会话，刷新可核对最新保存状态。
            </DialogDescription>
          </DialogHeader>
          {open && (
            <RunList
              projectId={projectId}
              onOpenPage={(id) => {
                setOpen(false);
                onOpenPage(id);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};
