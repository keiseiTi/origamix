import type { ApiReview, ProjectApiDocument } from '@origamix/shared';
import { Button } from '@origamix/ui';
import type { changes } from './changes';

export type Review = ApiReview & { next: ProjectApiDocument; diff: ReturnType<typeof changes> };

export const ReviewPanel = ({ review, save }: { review: Review; save: () => void }) => (
  <div className='space-y-3'>
    <h3 className='font-medium'>确认 {review.diff.length} 项变更</h3>
    <p className='text-muted-foreground'>保存后会更新项目共享配置。展开查看修改前后的内容。</p>
    {review.impacts.length > 0 && (
      <div className='rounded-lg border p-3'>
        <h4 className='font-medium'>影响清单</h4>
        {review.impacts.map(({ apiId, location, blocked }, i) => (
          <p key={i} className={'break-all ' + (blocked ? 'text-destructive' : '')}>
            {blocked ? '已拦截' : '需核对'} ·{' '}
            {review.diff.find((d) => d.kind === '接口' && d.id === apiId)?.name ??
              review.next.operations.find((o) => o.apiId === apiId)?.name}{' '}
            {location}
          </p>
        ))}
      </div>
    )}
    {review.diff.map(({ kind, id, state, name, from, to }) => (
      <details key={kind + id} className='rounded-lg border p-3'>
        <summary className='cursor-pointer break-all'>
          {state}
          {kind} · {name}
        </summary>
        <div className='mt-2 grid gap-2 sm:grid-cols-2'>
          {[from, to].map((value, i) => (
            <div className='min-w-0' key={i}>
              {i ? '修改后' : '修改前'}
              <pre className='mt-1 max-h-72 overflow-auto rounded bg-muted p-2 font-mono text-xs'>
                {JSON.stringify(value, null, 2) ?? '—'}
              </pre>
            </div>
          ))}
        </div>
      </details>
    ))}
    <Button disabled={review.impacts.some((i) => i.blocked)} onClick={save}>
      确认保存
    </Button>
  </div>
);
