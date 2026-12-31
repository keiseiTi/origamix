import { useEffect, useState } from 'react';
import { Button, Input, Textarea, Dialog, DialogContent, DialogTitle } from '@origamix/ui';
import { responseSamples } from '@origamix/api-core';
import type {
  ApiCenterProject,
  ApiCenterResponse,
  ApiScenario,
  ScenarioEdit,
} from '@origamix/shared';
import { useBackendServices } from '@/services/context';
import { errorMessage } from '@/lib/error-message';
import { useApiReview } from './use-api-review';

type Service = ApiCenterProject['services'][number];
type Props = {
  apiProjectId: string;
  service: Service;
  operation: Service['operations'][number];
  title: string;
  close: () => void;
};
type Outcome = ApiScenario['outcome'];

export const ScenarioEditor = ({ apiProjectId, service, operation, title, close }: Props) => {
  const { apiLibrary: api } = useBackendServices();
  const { operationKey, contractDigest, pointer } = operation;
  const { serviceId } = service;
  const [items, setItems] = useState<ApiCenterResponse['scenarios']>([]);
  const [target, setTarget] = useState<ScenarioEdit['target']>();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Outcome['kind']>('response');
  const [status, setStatus] = useState(200);
  const [media, setMedia] = useState('application/json');
  const [body, setBody] = useState('');
  const [headers, setHeaders] = useState('');
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [refresh, setRefresh] = useState(0);

  const fill = (outcome: Outcome) => {
    setKind(outcome.kind);
    if (outcome.kind === 'response') {
      setStatus(outcome.status);
      setMedia(outcome.mediaType ?? '');
      setBody(outcome.body ?? '');
      setHeaders(outcome.headers?.map((h) => h.name + ': ' + h.value).join('\n') ?? '');
    }
  };
  const reset = () => {
    setTarget(undefined);
    setName('');
    setError('');
    setRemoving(false);
    fill({ kind: 'response', status: 200, mediaType: 'application/json' });
  };
  const action = useApiReview(() => {
    reset();
    setRefresh((v) => v + 1);
  });
  useEffect(() => {
    let current = true;
    void api
      .scenarios({ apiProjectId, serviceId, operationKey })
      .then((data) => {
        if (current) setItems(data);
      })
      .catch(() => {
        if (current) setError('场景列表读取失败，请重新打开');
      });
    return () => {
      current = false;
    };
  }, [api, apiProjectId, serviceId, operationKey, refresh]);
  const load = async (scenarioId: string, revision: number) => {
    setReading(true);
    try {
      const scene = await api.scenario({
        apiProjectId,
        serviceId,
        operationKey,
        scenarioId,
        revision,
      });
      reset();
      setTarget({ scenarioId, revision });
      setName(scene.name);
      fill(scene.outcome);
    } catch (reason) {
      setError(errorMessage(reason, '读取场景失败'));
    } finally {
      setReading(false);
    }
  };
  const generate = (mode: 'model' | 'example') => {
    try {
      fill(responseSamples(service.document, pointer).generate(mode, status, media || undefined));
      setError('');
    } catch (reason) {
      setError(errorMessage(reason, '请手工填写'));
    }
  };
  const save = (remove = false) => {
    try {
      const outcome: Outcome =
        kind === 'response'
          ? {
              kind,
              status,
              mediaType: media || undefined,
              body: media ? body : undefined,
              headers: headers.trim()
                ? headers
                    .trim()
                    .split('\n')
                    .map((line) => {
                      const separator = line.indexOf(':');
                      if (separator < 1) throw new Error('请按 名称: 值 填写响应头');
                      return {
                        name: line.slice(0, separator).trim(),
                        value: line.slice(separator + 1).trim(),
                      };
                    })
                : undefined,
            }
          : { kind };
      if (!remove) responseSamples(service.document, pointer).check(outcome);
      const value = remove ? null : { name: name.trim(), outcome };
      setError('');
      void action.save({ apiProjectId }, (requestId) =>
        api.editScenario({
          apiProjectId,
          serviceId,
          operationKey,
          contractDigest,
          target,
          value,
          requestId,
        }),
      );
    } catch (reason) {
      setError(errorMessage(reason, '请检查场景内容'));
    }
  };
  const locked = action.busy || !!action.pending;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !locked) close();
      }}
    >
      <DialogContent className='max-h-[88vh] overflow-y-auto sm:max-w-2xl'>
        <DialogTitle className='break-all pr-6'>Mock 场景 · {title}</DialogTitle>
        <p className='text-sm text-muted-foreground'>
          保存原始响应。请使用合成数据，模拟令牌只填 synthetic-token。场景不会进入应用源码。
        </p>
        <fieldset className='min-w-0 space-y-3 text-sm' disabled={locked || reading}>
          <div className='flex flex-wrap gap-2'>
            <Button size='sm' variant={!target ? 'default' : 'outline'} onClick={reset}>
              新建场景
            </Button>
            {items.map((item) => (
              <Button
                key={item.scenarioId}
                className='max-w-full'
                size='sm'
                variant={target?.scenarioId === item.scenarioId ? 'default' : 'outline'}
                onClick={() => void load(item.scenarioId, item.revision)}
              >
                <span className='truncate'>{item.name}</span>{' '}
                {item.valid ? 'r' + item.revision : '已失效'}
              </Button>
            ))}
          </div>
          <label className='block'>
            场景名称
            <Input
              value={name}
              maxLength={100}
              placeholder='例如 空列表'
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className='flex items-center gap-2'>
            返回方式
            <select
              className='rounded-md border bg-background p-2'
              value={kind}
              onChange={(e) => setKind(e.target.value as Outcome['kind'])}
            >
              <option value='response'>HTTP 响应</option>
              <option value='timeout'>超时</option>
              <option value='network'>网络中断</option>
              <option value='cancelled'>取消请求</option>
            </select>
          </label>
          {kind === 'response' && (
            <>
              <div className='flex flex-wrap gap-3'>
                <label className='w-24'>
                  HTTP 状态
                  <Input
                    type='number'
                    min={200}
                    max={599}
                    value={status}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setStatus(next);
                      if ([204, 205, 304].includes(next)) {
                        setMedia('');
                        setBody('');
                      }
                    }}
                  />
                </label>
                <label className='min-w-40 flex-1'>
                  响应格式
                  <Input
                    placeholder='无正文时留空'
                    value={media}
                    onChange={(e) => setMedia(e.target.value)}
                  />
                </label>
              </div>
              <div className='flex flex-wrap gap-2'>
                <Button variant='outline' size='sm' onClick={() => generate('example')}>
                  使用规范示例
                </Button>
                <Button variant='outline' size='sm' onClick={() => generate('model')}>
                  按模型生成
                </Button>
              </div>
              {media && (
                <Textarea
                  aria-label='响应正文'
                  className='min-h-36 font-mono'
                  value={body}
                  maxLength={65536}
                  onChange={(e) => setBody(e.target.value)}
                />
              )}
              <details>
                <summary className='cursor-pointer'>响应头（可选）</summary>
                <Textarea
                  aria-label='响应头'
                  placeholder='X-Example: test'
                  value={headers}
                  onChange={(e) => setHeaders(e.target.value)}
                />
              </details>
            </>
          )}
          <div className='flex flex-wrap justify-end gap-2'>
            {target && (
              <Button variant='outline' onClick={() => (removing ? save(true) : setRemoving(true))}>
                {removing ? '确认删除场景' : '删除场景'}
              </Button>
            )}
            <Button disabled={!name.trim()} onClick={() => save()}>
              保存场景
            </Button>
          </div>
        </fieldset>
        {action.pending && (
          <div className='flex gap-2'>
            <Button disabled={action.busy} onClick={action.checkReceipt}>
              查询回执
            </Button>
            {action.pending.checked && <Button onClick={action.retry}>重试原请求</Button>}
          </div>
        )}
        {(error || action.error) && (
          <p className='text-sm text-destructive' role='alert'>
            {error || action.error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
};
