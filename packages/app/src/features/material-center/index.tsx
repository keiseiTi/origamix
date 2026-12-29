import { useState } from 'react';
import { catalogTabs, materialSelectClass } from './catalog-view';
import { MaterialImportForm } from './material-import-form';
import { MaterialCard } from './material-card';
import { useMaterialCatalog } from './use-material-catalog';
import { Button, Input } from '@origamix/ui';
import { useWorkbench } from '@/store/workbench';

export const MaterialCenter = () => {
  const { workspace, useWorkspaceStore } = useWorkbench();
  const projects = useWorkspaceStore((s) => s.projects).filter(
    (p) => p.runtime !== 'external' && !p.manifestMissing,
  );

  const {
    publish,
    install,
    remove,
    inspectVersion,
    selectProject,
    selectTab,
    search,
    visible,
    project,
    query,
    tab,
    error,
    notice,
    busy,
    setError,
    pagination,
  } = useMaterialCatalog();

  const [upload, setUploadOpen] = useState(false);
  const [initialSource, setInitialSource] = useState('');
  const [formVersion, setFormVersion] = useState(0);
  const canInstall =
    projects.some((p) => p.id === project) &&
    workspace.permissions?.project(project).edit !== false;

  return (
    <main className='mx-auto max-w-6xl space-y-5 p-5 text-foreground'>
      <header className='flex flex-wrap items-center justify-between gap-3'>
        <div>
          <h1 className='text-xl font-semibold'>
            {workspace.kind === 'local'
              ? '本地物料'
              : workspace.kind === 'cloud'
                ? '账号物料库'
                : '我的物料库'}
          </h1>
          <p className='mt-1 text-sm text-muted-foreground'>
            跨项目管理物料。安装后在编辑器的「组合模块」中使用。
          </p>
        </div>
        <Button
          disabled={busy}
          onClick={() => {
            setUploadOpen(!upload);
          }}
        >
          {upload ? '收起' : '导入物料'}
        </Button>
      </header>

      <div hidden={!upload}>
        <MaterialImportForm
          key={formVersion}
          initialSource={initialSource}
          busy={busy}
          report={setError}
          publish={async (item) => {
            if (await publish(item)) {
              setInitialSource('');
              setUploadOpen(false);
              setFormVersion((v) => v + 1);
            }
          }}
        />
      </div>
      <div className='flex flex-wrap items-center gap-2'>
        {catalogTabs.map((label) => (
          <Button
            key={label}
            variant={tab === label ? 'default' : 'ghost'}
            onClick={() => selectTab(label)}
          >
            {label}
          </Button>
        ))}
        <div className='ml-auto w-44'>
          <Input
            placeholder='搜索物料'
            maxLength={165}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        <select
          className={materialSelectClass}
          aria-label='目标项目'
          value={project}
          onChange={(e) => selectProject(e.target.value)}
        >
          <option value=''>选择目标项目</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      {error && (
        <p role='alert' className='text-sm text-destructive'>
          {error}
        </p>
      )}
      {notice && (
        <p role='status' className='text-sm'>
          {notice}
        </p>
      )}
      <div className='grid gap-4 md:grid-cols-2 xl:grid-cols-3'>
        {visible.map(({ key, summary, item, source, isInstalled }) => (
          <MaterialCard
            key={key}
            summary={summary}
            item={item}
            source={source}
            isInstalled={isInstalled}
            busy={busy}
            canInstall={canInstall}
            onInspect={() => inspectVersion(key)}
            onInstall={install}
            onRemove={remove}
            onEdit={(item) => {
              setInitialSource(JSON.stringify(item, null, 2));
              setFormVersion((v) => v + 1);
              setUploadOpen(true);
            }}
          />
        ))}
      </div>
      {tab !== '项目已安装' && (pagination.hasPrevious || pagination.hasNext) && (
        <div className='flex items-center justify-center gap-3'>
          <Button
            variant='outline'
            disabled={!pagination.hasPrevious || busy}
            onClick={pagination.previous}
          >
            上一页
          </Button>
          <span>第 {pagination.number} 页</span>
          <Button
            variant='outline'
            disabled={!pagination.hasNext || busy}
            onClick={pagination.next}
          >
            下一页
          </Button>
        </div>
      )}
      {!visible.length && (
        <p className='p-10 text-center text-muted-foreground'>
          {tab === '项目已安装' && !project ? '请先选择目标项目' : '没有匹配的物料'}
        </p>
      )}
    </main>
  );
};
