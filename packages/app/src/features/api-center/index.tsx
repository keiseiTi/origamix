import { DebugRequest } from './debug';
import type { RequestClient } from '@origamix/runtime';
import { useRef, useEffect, useState } from 'react';
import { Button, Dialog, DialogContent, DialogTitle } from '@origamix/ui';
import { ArrowLeft } from 'lucide-react';
import {
  isProjectApiDocument,
  type ProjectApiDocument,
  type ProjectApiOperation,
} from '@origamix/shared';
import { useBackendServices } from '@/services/context';
import { useWorkbench } from '@/store/workbench';
import type { ProjectItem } from '@/store/workspace';
import { projectKey } from '@/services/workspaces';
import { changes } from './changes';
import { ServiceForm, OperationForm } from './forms';
import { ImportForm } from './import-form';

import { ApiList } from './api-list';
import { ReviewPanel, type Review } from './review-panel';
type View =
  { type: 'list' | 'settings' | 'import' } | { type: 'edit'; operation?: ProjectApiOperation };
type Props = { project: ProjectItem; onClose: () => void; flushEditor: () => Promise<void> };
export const ApiCenter = (props: Props) => {
  const { workspace, instanceId } = useWorkbench();
  const scope = projectKey({ ...workspace, projectId: props.project.id });
  return <ApiCenterSession key={JSON.stringify([instanceId, scope])} {...props} scope={scope} />;
};

const ApiCenterSession = ({ project, onClose, flushEditor, scope }: Props & { scope: string }) => {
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
  const [view, setView] = useState<View>({ type: 'list' });
  const screen = view.type;
  const operation = view.type === 'edit' ? view.operation : undefined;
  const [service, setService] = useState('');
  const [preference, setPreference] = useState({ key: '', id: '' });
  const [filters, setFilters] = useState({ tag: '', query: '' });
  const [review, setReview] = useState<Review>();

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

  const sessionRef = useRef<RequestClient | undefined>(undefined);
  const [applied, setApplied] = useState<number>();

  useEffect(
    () => () => {
      sessionRef.current?.dispose();
      sessionRef.current = undefined;
    },
    [doc, preference.id, scope],
  );

  const active = doc?.services.find((v) => v.serviceId === service) ?? doc?.services[0];

  const back = () => {
    setError('');
    if (review) setReview(undefined);
    else setView({ type: 'list' });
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
      setView({ type: 'list' });
      setReview(undefined);
      setFilters({ tag: '', query: '' });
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
          <DialogTitle className='truncate'>{project.name} · 接口调试</DialogTitle>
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
                <ApiList
                  doc={doc}
                  active={active}
                  editable={editable}
                  local={workspace.kind === 'local'}
                  applied={applied}
                  environmentId={preference.id}
                  filters={filters}
                  onFilter={setFilters}
                  onService={(id) => {
                    setService(id);
                    setFilters({ tag: '', query: '' });
                  }}
                  onSettings={() => setView({ type: 'settings' })}
                  onImport={() => setView({ type: 'import' })}
                  onEdit={(operation) => setView({ type: 'edit', operation })}
                  onEnvironment={(id) => {
                    setPreference({ ...preference, id });
                    try {
                      localStorage.setItem(preference.key, id);
                    } catch {
                      setError('无法在本机保存选择');
                    }
                  }}
                  onApply={() =>
                    void run(async () => {
                      setApplied(undefined);
                      const applied = await apiCatalog.apply(project.id, doc.revision);
                      setApplied(applied.revision);
                    })
                  }
                />
              )}
            </div>
          </fieldset>
        )}
      </DialogContent>
    </Dialog>
  );
};
