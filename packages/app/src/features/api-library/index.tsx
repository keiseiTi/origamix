import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Button, Input } from '@origamix/ui';
import { Plus, RefreshCw } from 'lucide-react';
import { useWorkbench } from '@/store/workbench';
import { useBackendServices } from '@/services/context';
import { errorMessage } from '@/lib/error-message';
import { emptyWorkspace, type Workspace } from './workspace';
import { SourcePanel } from './source-panel';
import { InstalledPanel } from './installed-panel';
import { ReviewDialog } from './review-dialog';
import { useApiReview } from './use-api-review';

// Do not show the previous selection while a different application is loading.
const useResource = <T,>(
  key: string,
  load: (id: string) => Promise<T>,
  refresh: number,
): { data?: T; error?: string } => {
  const [result, setResult] = useState<{
    key: string;
    refresh: number;
    data?: T;
    error?: string;
  }>();
  useEffect(() => {
    if (!key) return;
    let active = true;
    void load(key)
      .then((data) => {
        if (active) setResult({ key, refresh, data });
      })
      .catch((reason) => {
        if (active) setResult({ key, refresh, error: errorMessage(reason, '读取失败') });
      });
    return () => {
      active = false;
    };
  }, [key, load, refresh]);
  return result?.key === key && result.refresh === refresh ? result : {};
};

export const ApiLibrary = () => {
  const { workspace, useWorkspaceStore } = useWorkbench();
  const projects = useWorkspaceStore((s) => s.projects).filter(
    (p) => p.runtime !== 'external' && !p.manifestMissing,
  );
  const { apiLibrary: api, notifyProjectPagesChanged } = useBackendServices();
  const [params] = useSearchParams();
  const [installedTab, setTab] = useState(params.has('project'));
  const [application, setApplication] = useState(params.get('project') ?? '');
  const [selected, setSelected] = useState('');
  const [name, setName] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [serviceIds, setServiceIds] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<string, Workspace>>({});
  const committing = useRef<{ key: string; tab?: string; importing: boolean } | undefined>(
    undefined,
  );

  const list = useResource('library', api.list, refresh);
  const sourceId =
    list.data?.find((p) => p.apiProjectId === selected)?.apiProjectId ??
    list.data?.[0]?.apiProjectId ??
    '';
  const selectedSource = list.data?.find((item) => item.apiProjectId === sourceId);
  const source = useResource(installedTab ? '' : sourceId, api.read, refresh);
  const services = source.data?.project.services;
  const service = services?.find((s) => s.serviceId === serviceIds[sourceId]) ?? services?.[0];
  const key = sourceId + ':' + service?.serviceId;
  const state = drafts[key] ?? emptyWorkspace();
  const view = { ...state, folder: service?.folders.includes(state.folder) ? state.folder : '' };
  const patch = (changes: Partial<Workspace>) =>
    setDrafts((prev) => ({ ...prev, [key]: { ...(prev[key] ?? emptyWorkspace()), ...changes } }));
  const projectId = projects.find((p) => p.id === application)?.id ?? '';
  const installed = useResource(projectId, api.installed, refresh);
  const editable = !!projectId && (workspace.permissions?.project(projectId).edit ?? true);
  const actions = useApiReview((scope, id) => {
    if ('creation' in scope) {
      setSelected(id);
      setName('');
    }
    if ('projectId' in scope) {
      notifyProjectPagesChanged(scope.projectId);
      setTab(true);
    }
    if ('apiProjectId' in scope && committing.current) {
      const saved = committing.current;
      setDrafts((prev) => {
        const view = prev[saved.key];
        if (!view) return prev;
        return {
          ...prev,
          [saved.key]: {
            ...view,
            selected: [],
            ...(saved.importing ? { text: '', panel: '接口' } : {}),
            ...(saved.tab
              ? { tabs: view.tabs.filter((t) => t.key !== saved.tab), active: '' }
              : {}),
          },
        };
      });
    }
    setRefresh((v) => v + 1);
    setNotice('已保存');
  });
  const error = actions.error || installed.error || (!installedTab && (source.error || list.error));
  return (
    <main className='mx-auto max-w-[1600px] space-y-5 px-4 py-6 text-foreground sm:px-8'>
      <ReviewDialog {...actions} />
      {actions.pending && (
        <div className='flex flex-wrap items-center gap-3 text-sm' role='status'>
          提交结果待核对，请勿重复提交。
          <Button disabled={actions.busy} variant='outline' onClick={actions.checkReceipt}>
            查询回执
          </Button>
          {actions.pending.checked && (
            <Button disabled={actions.busy} onClick={() => void actions.retry()}>
              重试原请求
            </Button>
          )}
        </div>
      )}
      {error ? (
        <p role='alert' className='break-all text-sm text-destructive'>
          {error}
        </p>
      ) : (
        notice && (
          <p role='status' className='text-sm text-muted-foreground'>
            {notice}
          </p>
        )
      )}
      <fieldset
        className='min-w-0 space-y-6'
        disabled={actions.busy || !!actions.pending}
        onChange={() => setNotice('')}
      >
        <header className='flex flex-wrap items-center justify-between gap-4 border-b pb-4'>
          <div className='flex gap-1 rounded-lg bg-muted p-1'>
            {['API 项目', '项目接口'].map((label, index) => (
              <Button
                key={label}
                aria-pressed={installedTab === !!index}
                size='sm'
                variant={installedTab === !!index ? 'outline' : 'ghost'}
                onClick={() => {
                  setTab(!!index);
                  setNotice('');
                }}
              >
                {label}
              </Button>
            ))}
          </div>
          <div className='flex min-w-0 flex-wrap items-center gap-2 text-sm'>
            <label htmlFor='target-project'>目标应用</label>
            <select
              id='target-project'
              className='h-9 max-w-full rounded-lg border bg-background px-3'
              value={projectId}
              onChange={(event) => setApplication(event.target.value)}
            >
              <option value=''>选择应用</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <Button
              variant='ghost'
              size='icon'
              aria-label='刷新'
              onClick={() => {
                setRefresh((v) => v + 1);
                setNotice('');
              }}
            >
              <RefreshCw />
            </Button>
          </div>
        </header>
        {installedTab ? (
          !projectId ? (
            <p className='text-sm text-muted-foreground'>选择应用查看已安装的接口。</p>
          ) : installed.data !== undefined ? (
            <InstalledPanel
              key={installed.data?.snapshotId}
              snapshot={installed.data}
              canUpgrade={(id) =>
                !!list.data?.some((s) => s.apiProjectId === id && s.access.install && !s.archived)
              }
              editable={editable}
              preview={actions.preview}
            />
          ) : (
            !installed.error && <p>正在读取项目接口…</p>
          )
        ) : (
          <div className='grid min-w-0 gap-7 md:grid-cols-[13rem_minmax(0,1fr)]'>
            <aside className='min-w-0 space-y-4'>
              <h1 className='text-base font-semibold'>{workspace.name} · API 项目</h1>
              {workspace.permissions?.create !== false && (
                <form
                  className='flex gap-2'
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (name.trim()) void actions.create(name.trim());
                  }}
                >
                  <Input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    aria-label='API 项目名称'
                    placeholder='新项目名称'
                    maxLength={200}
                  />
                  <Button
                    type='submit'
                    size='icon'
                    disabled={!name.trim()}
                    aria-label='创建 API 项目'
                  >
                    <Plus />
                  </Button>
                </form>
              )}
              <Input
                aria-label='搜索 API 项目'
                placeholder='搜索项目'
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <nav className='space-y-1' aria-label='API 项目列表'>
                {list.data
                  ?.filter((item) => item.name.toLowerCase().includes(query.toLowerCase()))
                  .map((item) => (
                    <Button
                      className='h-auto w-full justify-between gap-2 px-3 py-2'
                      key={item.apiProjectId}
                      variant={sourceId === item.apiProjectId ? 'secondary' : 'ghost'}
                      aria-pressed={sourceId === item.apiProjectId}
                      onClick={() => {
                        setSelected(item.apiProjectId);
                        setNotice('');
                      }}
                    >
                      <span className='truncate'>{item.name}</span>
                      <span className='text-xs text-muted-foreground'>
                        {item.archived ? '已归档' : 'r' + item.revision}
                      </span>
                    </Button>
                  ))}
              </nav>
            </aside>
            {source.data && service && selectedSource ? (
              <SourcePanel
                key={key + ':' + source.data.project.revision}
                showApplication={(id) => {
                  setApplication(id);
                  setTab(true);
                }}
                project={source.data.project}
                service={service}
                archived={source.data.archived}
                access={selectedSource.access}
                view={view}
                patch={patch}
                selectService={(id) => setServiceIds((prev) => ({ ...prev, [sourceId]: id }))}
                projectId={projectId}
                installed={installed.data}
                editable={editable}
                preview={(change, tab) => {
                  committing.current = {
                    key,
                    tab,
                    importing: change.kind === 'import' || change.kind === 'copy',
                  };
                  void actions.preview(change);
                }}
              />
            ) : (
              !error && (
                <p className='rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground'>
                  {list.data?.length === 0
                    ? '还没有可见的 API 项目。创建后即可导入接口，无需先创建应用。'
                    : '正在读取 API 项目…'}
                </p>
              )
            )}
          </div>
        )}
      </fieldset>
    </main>
  );
};
