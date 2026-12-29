import { Button, Input } from '@origamix/ui';
import { Plus, Search, Settings2, Upload } from 'lucide-react';
import type { ProjectApiDocument, ProjectApiOperation } from '@origamix/shared';
import { selectStyle } from './forms';

interface Props {
  doc: ProjectApiDocument;
  active?: ProjectApiDocument['services'][number];
  environmentId: string;
  editable: boolean;
  local: boolean;
  applied?: number;
  filters: { tag: string; query: string };
  onFilter: (filters: Props['filters']) => void;
  onService: (id: string) => void;
  onEnvironment: (id: string) => void;
  onApply: () => void;
  onSettings: () => void;
  onImport: () => void;
  onEdit: (operation?: ProjectApiOperation) => void;
}

export const ApiList = ({
  doc,
  active,
  environmentId,
  editable,
  local,
  applied,
  filters: { tag, query },
  onFilter,
  onService,
  onEnvironment,
  onApply,
  onSettings,
  onImport,
  onEdit,
}: Props) => {
  const env = doc.environments.find((v) => v.environmentId === environmentId);
  const operations = doc.operations.filter((o) => o.serviceId === active?.serviceId);
  const tags = [...new Set(operations.flatMap((o) => o.tags))];
  const shown = operations.filter(
    (o) =>
      (!tag || o.tags.includes(tag)) &&
      [o.name, o.method, o.path, o.operationId, o.apiId, ...o.tags]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );

  return (
    <div className='space-y-4'>
      <div className='flex flex-wrap items-center gap-2 border-b pb-3'>
        <label className='flex min-w-0 items-center gap-2 text-muted-foreground'>
          我的调试环境
          <select
            className={selectStyle}
            value={env?.environmentId ?? ''}
            onChange={(e) => onEnvironment(e.target.value)}
          >
            <option value=''>未选择</option>
            {doc.environments.map((e) => (
              <option key={e.environmentId} value={e.environmentId}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
        {editable && local && doc.revision > 0 && (
          <Button variant='outline' onClick={onApply}>
            {applied === doc.revision ? '已应用至项目' : '应用 API 至项目'}
          </Button>
        )}
        {editable && (
          <Button variant='outline' className='ml-auto' onClick={onSettings}>
            <Settings2 />
            服务与环境
          </Button>
        )}
      </div>
      {!active ? (
        <p className='py-20 text-center text-muted-foreground'>
          {editable ? '先在「服务与环境」中添加一个服务，再创建或导入接口。' : '项目还没有服务。'}
        </p>
      ) : (
        <div className='grid min-w-0 gap-4 sm:grid-cols-[10rem_1fr]'>
          <div className='flex gap-1 overflow-auto sm:flex-col'>
            {doc.services.map((s) => (
              <Button
                key={s.serviceId}
                aria-pressed={active === s}
                variant={active === s ? 'secondary' : 'ghost'}
                className='shrink-0 justify-start'
                onClick={() => {
                  onService(s.serviceId);
                }}
              >
                <span className='truncate'>{s.name}</span>
              </Button>
            ))}
          </div>
          <section className='min-w-0 space-y-3'>
            <div className='flex flex-wrap items-center gap-2'>
              <h3 className='mr-auto font-medium'>
                {active.name} · {operations.length}
              </h3>
              {editable && (
                <>
                  <Button variant='outline' onClick={onImport}>
                    <Upload />
                    导入文档
                  </Button>
                  <Button onClick={() => onEdit()}>
                    <Plus />
                    新建接口
                  </Button>
                </>
              )}
            </div>
            {env && (
              <p className='break-all font-mono text-xs text-muted-foreground'>
                {active.endpoints.find((v) => v.environmentId === env.environmentId)?.baseUrl ??
                  '当前环境未配置基址'}
              </p>
            )}
            <div className='flex items-center gap-2'>
              <Search size={16} />
              <Input
                aria-label='搜索接口'
                placeholder='搜索名称、路径、方法或 ID'
                value={query}
                onChange={(e) => onFilter({ tag, query: e.target.value })}
              />
              <select
                className={selectStyle}
                aria-label='接口标签'
                value={tag}
                onChange={(e) => onFilter({ tag: e.target.value, query })}
              >
                <option value=''>全部标签</option>
                {tags.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </div>
            <div className='divide-y rounded-lg border'>
              {!shown.length && (
                <p className='p-10 text-center text-muted-foreground'>
                  {operations.length ? '没有匹配的接口' : '当前服务还没有接口'}
                </p>
              )}
              {shown.map((o) => (
                <Button
                  key={o.apiId}
                  variant='ghost'
                  className='h-auto w-full justify-start gap-3 rounded-none p-3 text-left'
                  onClick={() => onEdit(o)}
                >
                  <span className='w-14 shrink-0 font-mono text-xs font-semibold text-primary'>
                    {o.method}
                  </span>
                  <span className='min-w-0 flex-1'>
                    <span className='block truncate'>{o.name}</span>
                    <span className='block truncate font-mono text-xs text-muted-foreground'>
                      {o.path}
                    </span>
                  </span>
                  <span className='max-w-1/4 truncate text-xs text-muted-foreground'>
                    {o.tags.join(' · ')}
                  </span>
                </Button>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
