import { useMemo, useState } from 'react';
import { nanoid } from 'nanoid';
import { Button, Input } from '@origamix/ui';
import { Plus } from 'lucide-react';
import { inspectApiDocument } from '@origamix/api-core';
import type { ApiSnapshot } from '@origamix/shared';
import { ScenarioEditor } from './scenario-editor';
import { InstallForm } from './install-form';
import { DraftEditor } from './draft-editor';
import { ExportPanel } from './export-panel';
import { ImportPanel } from './import-panel';
import { OperationList } from './operation-list';
import { openTab, type Context, type Tab } from './workspace';

type Props = Context & {
  selectService: (id: string) => void;
  projectId: string;
  installed: ApiSnapshot | null | undefined;
  editable: boolean;
};

export const SourcePanel = (context: Props) => {
  const {
    project,
    service,
    archived,
    access,
    view,
    patch,
    preview,
    selectService,
    projectId,
    installed,
    editable,
  } = context;
  const { apiProjectId, revision } = project;
  const { operations } = useMemo(() => inspectApiDocument(service.document), [service.document]);
  const [editing, setEditing] = useState('');
  const [newName, setNewName] = useState('');
  const current = service.operations.find((op) => op.operationKey === editing);
  const active = view.tabs.find((t) => t.key === view.active);
  const linked = new Set(
    installed?.services
      .filter((s) => s.source?.apiProjectId === apiProjectId)
      .flatMap((s) => s.operations.map((o) => o.operationKey)),
  );
  const writable = access.edit && !archived;
  const panel = view.panel || (!operations.size && writable ? '导入规范' : '接口');
  const show = (panel: string) => patch({ panel, active: '' });
  const open = (kind: Tab['kind'], key: string) => {
    const existing = view.tabs.some((t) => t.key === key);
    patch({
      panel: kind === 'model' ? '数据模型' : '接口',
      active: key,
      tabs: existing ? view.tabs : [...view.tabs, openTab(context, kind, key)],
    });
  };
  const operationKeys = view.selected.filter((k) => !linked.has(k));
  return (
    <section className='min-w-0 space-y-4'>
      <header className='flex flex-wrap items-center justify-between gap-2'>
        <div className='min-w-0'>
          <h2 className='break-all text-lg font-semibold'>{project.name}</h2>
          <p className='text-xs text-muted-foreground'>
            修订 {revision} · {operations.size} 个接口 · {service.models.length} 个模型
            {archived ? ' · 已归档' : !access.edit ? ' · 只读' : ''}
            {!access.install && ' · 未授权随应用分发'}
          </p>
        </div>
        <select
          className='max-w-full rounded-lg border bg-background px-3 py-2 text-sm'
          aria-label='当前服务'
          value={service.serviceId}
          onChange={(e) => selectService(e.target.value)}
        >
          {project.services.map((s, i) => (
            <option key={s.serviceId} value={s.serviceId}>
              {i + 1} · {s.name}
            </option>
          ))}
        </select>
      </header>
      <div className='flex flex-wrap gap-1 border-b pb-2'>
        {['接口', '数据模型', '服务与环境', '导入规范', '导出', '设置']
          .filter((p) => writable || !['导入规范', '设置'].includes(p))
          .filter((p) => access.export || p !== '导出')
          .map((p) => (
            <Button
              key={p}
              size='sm'
              variant={panel === p ? 'secondary' : 'ghost'}
              onClick={() => (p === '服务与环境' ? open('settings', 'settings') : show(p))}
            >
              {p}
            </Button>
          ))}
      </div>
      {!!view.tabs.length && (
        <nav aria-label='已打开的标签' className='flex max-w-full gap-1 overflow-x-auto pb-1'>
          {view.tabs.map((t) => (
            <Button
              size='sm'
              key={t.key}
              aria-pressed={t.key === view.active}
              variant={t.key === view.active ? 'outline' : 'ghost'}
              onClick={() =>
                patch({ active: t.key, panel: t.kind === 'model' ? '数据模型' : '接口' })
              }
            >
              <span className='max-w-48 truncate'>
                {t.dirty ? '● ' : ''}
                {t.title}
              </span>
            </Button>
          ))}
        </nav>
      )}
      {panel === '设置' && writable && (
        <div className='flex flex-wrap gap-2 rounded-lg border p-4'>
          <Input
            aria-label='新名称'
            placeholder='项目或服务名称'
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <Button
            disabled={!newName.trim()}
            onClick={() => preview({ kind: 'addService', apiProjectId, revision, name: newName })}
          >
            新建服务
          </Button>
          <Button
            variant='outline'
            disabled={!newName.trim()}
            onClick={() => preview({ kind: 'rename', apiProjectId, revision, name: newName })}
          >
            重命名项目
          </Button>
          <Button
            variant='ghost'
            disabled={!access.manage}
            onClick={() => preview({ kind: 'archive', apiProjectId, revision })}
          >
            归档
          </Button>
        </div>
      )}
      {panel === '导入规范' && writable && <ImportPanel {...context} />}
      {panel === '导出' && access.export && <ExportPanel {...context} />}
      {['接口', '数据模型'].includes(panel) && (
        <div
          className={active ? 'grid min-w-0 gap-4 xl:grid-cols-[19rem_minmax(0,1fr)]' : 'min-w-0'}
        >
          <section className='min-w-0 space-y-3'>
            {panel === '数据模型' ? (
              <>
                {writable && (
                  <Button size='sm' onClick={() => open('model', 'new:' + nanoid())}>
                    <Plus />
                    新建模型
                  </Button>
                )}
                {service.models.map((m) => (
                  <Button
                    key={m.modelId}
                    size='sm'
                    className='w-full justify-start'
                    variant='ghost'
                    onClick={() => open('model', m.modelId)}
                  >
                    <span className='truncate'>{m.pointer.split('/').at(-1)}</span>
                  </Button>
                ))}
              </>
            ) : (
              <OperationList
                context={context}
                operations={operations}
                linked={linked}
                open={open}
                setEditing={setEditing}
              />
            )}
          </section>
          {active && <DraftEditor key={active.key} context={context} tab={active} />}
        </div>
      )}
      {current && (
        <ScenarioEditor
          apiProjectId={apiProjectId}
          service={service}
          operation={current}
          title={operations.get(current.pointer)?.path ?? current.pointer}
          close={() => setEditing('')}
        />
      )}
      {panel === '接口' && !!operationKeys.length && access.install && !archived && (
        <InstallForm
          key={projectId}
          {...context}
          projectId={projectId}
          installed={installed}
          canInstall={editable && !!projectId && installed !== undefined}
          operationKeys={operationKeys}
        />
      )}
    </section>
  );
};
