import { useState } from 'react';
import { Button, Input } from '@origamix/ui';
import type { ApiCenterResponse, ApiChangeRequest, ApiSnapshot } from '@origamix/shared';
import { errorMessage } from '@/lib/error-message';
import { useBackendServices } from '@/services/context';

type Props = {
  snapshot: ApiSnapshot;
  service: ApiSnapshot['services'][number];
  editable: boolean;
  canUpgrade: boolean;
  preview: (change: ApiChangeRequest) => void;
};

export const InstalledReview = ({ snapshot, service, editable, canUpgrade, preview }: Props) => {
  const { apiLibrary } = useBackendServices();
  const [refs, setRefs] = useState<ApiCenterResponse['references']>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState<number>();
  const [inherit, setInherit] = useState(false);
  const address = (env: string) =>
    service.endpoints.find((e) => e.environmentId === env)?.baseUrl ?? '';
  const [baseUrl, setBaseUrl] = useState(address('default'));
  const [previewUrl, setPreviewUrl] = useState(address('preview'));
  const { projectId, snapshotId } = snapshot;
  const { source, serviceId } = service;
  const target = { projectId, serviceId, installedRevision: snapshot.revision };

  const read = async (action: 'references' | 'upgrade') => {
    setBusy(true);
    setError('');
    try {
      if (action === 'references') {
        setRefs(undefined);
        const all = await apiLibrary.references(projectId, snapshotId);
        const ids = new Set(service.operations.map((op) => op.apiId));
        setRefs(all.filter((ref) => !ref.apiId || ids.has(ref.apiId)));
      } else if (source) {
        setRevision(undefined);
        setInherit(false);
        const latest = await apiLibrary.read(source.apiProjectId);
        if (latest.archived) throw new Error('来源已归档，当前副本仍可使用。');
        setRevision(latest.project.revision);
      }
    } catch (reason) {
      setError(errorMessage(reason, '读取失败，请刷新后重试'));
    } finally {
      setBusy(false);
    }
  };

  const upgrade = (mode: 'replace' | 'parallel') => {
    if (!source || !revision) return;
    preview({
      kind: 'upgrade',
      ...target,
      apiProjectId: source.apiProjectId,
      revision,
      mode,
      baseUrl: baseUrl.trim(),
      previewUrl: previewUrl.trim() || undefined,
      auth: inherit ? 'inherit' : 'none',
    });
  };

  return (
    <div className='space-y-3 p-4 text-sm'>
      <div className='flex flex-wrap gap-2'>
        <Button size='sm' variant='outline' disabled={busy} onClick={() => void read('references')}>
          检查引用
        </Button>
        {editable && canUpgrade && source && (
          <Button size='sm' variant='outline' disabled={busy} onClick={() => void read('upgrade')}>
            检查更新
          </Button>
        )}
        {editable && (
          <Button
            size='sm'
            variant='ghost'
            disabled={busy}
            onClick={() => preview({ kind: 'remove', ...target })}
          >
            移除副本
          </Button>
        )}
      </div>
      {error && (
        <p role='alert' className='text-destructive'>
          {error}
        </p>
      )}
      {refs && (
        <div className='space-y-2 break-all'>
          <p>当前应用 · {refs.length} 处引用或待核对项。离线分发的项目不在检查范围内。</p>
          <ul className='max-h-56 space-y-2 overflow-auto'>
            {refs.map((ref, i) => (
              <li key={i}>
                <p>{ref.location}</p>
                <p className='text-xs text-muted-foreground'>
                  {ref.apiId}{' '}
                  {ref.outputs.map((item) => item.nodeId + ' 使用 ' + item.path).join('，')}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
      {revision && source && (
        <div className='space-y-3 rounded-lg bg-muted/40 p-3'>
          <p>
            应用已关联 r{source.revision} · 来源当前 r{revision}。同一副本的操作及共享模型一起审阅。
          </p>
          <label className='block'>
            正式地址
            <Input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
          </label>
          <label className='block'>
            预览地址（留空使用正式地址）
            <Input value={previewUrl} onChange={(e) => setPreviewUrl(e.target.value)} />
          </label>
          <label className='flex items-center gap-2'>
            <input
              type='checkbox'
              checked={inherit}
              onChange={(e) => setInherit(e.target.checked)}
            />
            允许以上地址继承应用认证
          </label>
          <p className='text-muted-foreground'>
            原位升级沿用接口 ID。并存会保留原副本，并为新版分配新
            ID。请在逻辑流编辑器中切换接口、核对下游字段并保存版本。
          </p>
          <div className='flex flex-wrap gap-2'>
            <Button size='sm' disabled={!baseUrl.trim() || busy} onClick={() => upgrade('replace')}>
              审阅原位升级
            </Button>
            <Button
              size='sm'
              variant='outline'
              disabled={!baseUrl.trim() || busy}
              onClick={() => upgrade('parallel')}
            >
              审阅并存
            </Button>
            <Button size='sm' variant='ghost' onClick={() => setRevision(undefined)}>
              收起
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
