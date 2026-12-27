import { DebugRequest } from './debug';
import type { OrigamixApp } from '@origamix/runtime';
import { useRef, useEffect, useState } from 'react';
import { Button, Dialog, DialogContent, DialogTitle, Input } from '@origamix/ui';
import { ArrowLeft, Plus, Search, Settings2, Upload } from 'lucide-react';
import {
  isProjectApiDocument,
  type ApiReview,
  type ProjectApiDocument,
  type ProjectApiOperation,
} from '@origamix/shared';
import { useBackendServices } from '@/services/context';
import { useWorkbench } from '@/store/workbench';
import type { ProjectItem } from '@/store/workspace';
import { projectKey } from '@/services/workspaces';
import { changes } from './changes';
import { ServiceForm, OperationForm, selectStyle } from './forms';
import { ImportForm } from './import-form';

type Props = { project: ProjectItem; onClose: () => void; flushEditor: () => Promise<void> };
type Review = ApiReview & { next: ProjectApiDocument; diff: ReturnType<typeof changes> };
const ReviewPanel = ({ review, save }: { review: Review; save: () => void }) => (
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

export const ApiCenter = ({ project, onClose, flushEditor }: Props) => {
  const { workspace } = useWorkbench();
  const {
    projectsService: { apiCatalog },
    notifyProjectPagesChanged,
  } = useBackendServices();
  const editable = workspace.permissions?.project(project.id).edit ?? true;
  const [doc, setDoc] = useState<ProjectApiDocument>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, reload] = useState(0);
  const [screen, setScreen] = useState<'list' | 'settings' | 'import' | 'edit'>('list');
  const [service, setService] = useState('');
  const [preference, setPreference] = useState({ key: '', id: '' });
  const [tag, setTag] = useState('');
  const [query, setQuery] = useState('');
  const [operation, setOperation] = useState<ProjectApiOperation>();
  const [review, setReview] = useState<Review>();
  const scope = projectKey({ ...workspace, projectId: project.id });
  useEffect(() => {
    let ignore = false;
    void apiCatalog
      .load(project.id)
      .then(({ document, preferenceKey }) => {
        if (ignore) return;
        const key = scope + ':' + preferenceKey;
        setDoc(document);
        setPreference({ key, id: localStorage.getItem(key) ?? '' });
      })
      .catch((e) => {
        if (!ignore) setError(e.message);
      });
    return () => {
      ignore = true;
    };
  }, [apiCatalog, scope, project.id, attempt]);
  const sessionRef = useRef<OrigamixApp | undefined>(undefined);
  const [applied, setApplied] = useState<number>();
  useEffect(
    () => () => {
      sessionRef.current?.dispose();
      sessionRef.current = undefined;
    },
    [doc, preference.id, scope],
  );
  const active = doc?.services.find((v) => v.serviceId === service) ?? doc?.services[0];
  const env = doc?.environments.find((v) => v.environmentId === preference.id);
  const operations = doc?.operations.filter((o) => o.serviceId === active?.serviceId) ?? [];
  const tags = [...new Set(operations.flatMap((o) => o.tags))];
  const shown = operations.filter(
    (o) =>
      (!tag || o.tags.includes(tag)) &&
      [o.name, o.method, o.path, o.operationId, o.apiId, ...o.tags]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );
  const back = () => {
    setError('');
    if (review) setReview(undefined);
    else setScreen('list');
  };
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const preview = (next: ProjectApiDocument) =>
    void run(async () => {
      if (!doc || !editable) return;
      if (!isProjectApiDocument(next))
        throw new Error(
          '检查名称、路径、服务基址和 Schema。同一服务内不能重复命名或重复使用相同方法和路径。',
        );
      const diff = changes(doc, next);
      if (!diff.length) throw new Error('配置没有变化');
      await flushEditor();
      setReview({ next, diff, ...(await apiCatalog.review(next)) });
    });
  const save = () =>
    void run(async () => {
      if (!review || !editable) return;
      setDoc(await apiCatalog.save(review.next, review.confirmation));
      notifyProjectPagesChanged(project.id);
      setScreen('list');
      setReview(undefined);
      setTag('');
      setQuery('');
    });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          if (screen === 'list') onClose();
          else back();
        }
      }}
    >
      <DialogContent
        className='flex h-[82vh] max-h-[900px] flex-col gap-3 overflow-hidden sm:max-w-4xl'
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        showCloseButton={screen === 'list'}
      >
        <div className='flex shrink-0 items-center gap-2 pr-6'>
          {screen !== 'list' && (
            <Button variant='ghost' disabled={busy} onClick={back}>
              <ArrowLeft />
              {review ? '返回编辑' : '返回列表'}
            </Button>
          )}
          <DialogTitle className='truncate'>API 中心 · {project.name}</DialogTitle>
          {doc && (
            <span className='shrink-0 text-xs text-muted-foreground'>
              {editable ? '' : '只读 · '}修订 {doc.revision}
            </span>
          )}
        </div>
        {error && (
          <div role='alert' className='break-all text-destructive'>
            {error}{' '}
            {!doc && (
              <Button
                variant='ghost'
                onClick={() => {
                  setError('');
                  reload((v) => v + 1);
                }}
              >
                重试
              </Button>
            )}
          </div>
        )}
        {(busy || (!doc && !error)) && <p role='status'>正在处理…</p>}
        {doc && (
          <fieldset disabled={busy} className='min-h-0 min-w-0 flex-1 overflow-auto'>
            {review && <ReviewPanel review={review} save={save} />}
            <div hidden={!!review}>
              {screen === 'settings' && <ServiceForm doc={doc} review={preview} error={setError} />}
              {screen === 'import' && active && (
                <>
                  <h3 className='mb-3 font-medium'>导入到 {active.name}</h3>
                  <ImportForm
                    doc={doc}
                    serviceId={active.serviceId}
                    error={setError}
                    review={preview}
                  />
                </>
              )}
              {screen === 'edit' && active && (
                <>
                  <h3 className='mb-3 font-medium'>
                    {active.name} · {operation ? '接口详情' : '新建接口'}
                  </h3>
                  {operation && (
                    <DebugRequest
                      op={operation}
                      doc={doc}
                      environmentId={preference.id}
                      sessionRef={sessionRef}
                    />
                  )}
                  <OperationForm
                    doc={doc}
                    editable={editable}
                    operation={operation}
                    serviceId={active.serviceId}
                    error={setError}
                    review={preview}
                  />
                </>
              )}
              {screen === 'list' && (
                <div className='space-y-4'>
                  <div className='flex flex-wrap items-center gap-2 border-b pb-3'>
                    <label className='flex min-w-0 items-center gap-2 text-muted-foreground'>
                      我的调试环境
                      <select
                        className={selectStyle}
                        value={env?.environmentId ?? ''}
                        onChange={(e) => {
                          const id = e.target.value;
                          setPreference({ ...preference, id });
                          try {
                            localStorage.setItem(preference.key, id);
                          } catch {
                            setError('无法在本机保存选择');
                          }
                        }}
                      >
                        <option value=''>未选择</option>
                        {doc.environments.map((e) => (
                          <option key={e.environmentId} value={e.environmentId}>
                            {e.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    {editable && workspace.kind === 'local' && doc.revision > 0 && (
                      <Button
                        variant='outline'
                        onClick={() =>
                          void run(async () => {
                            setApplied(undefined);
                            const applied = await apiCatalog.apply(project.id, doc.revision);
                            setApplied(applied.revision);
                          })
                        }
                      >
                        {applied === doc.revision ? '已应用至项目' : '应用 API 至项目'}
                      </Button>
                    )}
                    {editable && (
                      <Button
                        variant='outline'
                        className='ml-auto'
                        onClick={() => setScreen('settings')}
                      >
                        <Settings2 />
                        服务与环境
                      </Button>
                    )}
                  </div>
                  {!active ? (
                    <p className='py-20 text-center text-muted-foreground'>
                      {editable
                        ? '先在「服务与环境」中添加一个服务，再创建或导入接口。'
                        : '项目还没有服务。'}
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
                              setService(s.serviceId);
                              setTag('');
                              setQuery('');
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
                              <Button variant='outline' onClick={() => setScreen('import')}>
                                <Upload />
                                导入文档
                              </Button>
                              <Button
                                onClick={() => {
                                  setOperation(undefined);
                                  setScreen('edit');
                                }}
                              >
                                <Plus />
                                新建接口
                              </Button>
                            </>
                          )}
                        </div>
                        {env && (
                          <p className='break-all font-mono text-xs text-muted-foreground'>
                            {active.endpoints.find((v) => v.environmentId === env.environmentId)
                              ?.baseUrl ?? '当前环境未配置基址'}
                          </p>
                        )}
                        <div className='flex items-center gap-2'>
                          <Search size={16} />
                          <Input
                            aria-label='搜索接口'
                            placeholder='搜索名称、路径、方法或 ID'
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                          />
                          <select
                            className={selectStyle}
                            aria-label='接口标签'
                            value={tag}
                            onChange={(e) => setTag(e.target.value)}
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
                              onClick={() => {
                                setOperation(o);
                                setScreen('edit');
                              }}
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
              )}
            </div>
          </fieldset>
        )}
      </DialogContent>
    </Dialog>
  );
};
