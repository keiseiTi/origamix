import { useEffect, useRef, useState } from 'react';
import { Button } from '@origamix/ui';
import type { ApplicationConfig, PagePreviewSnapshot } from '@origamix/shared';
import {
  allowsHttp,
  operationSource,
  prepareRequestPlan,
  type Choice,
} from '@/preview/request-plan';
import { useBackendServices } from '@/services/context';
import { errorMessage } from '@/lib/error-message';
import { modes, authOperationIds, type RequestPlan } from '@/preview/request-session';

type Props = {
  snapshot: Pick<PagePreviewSnapshot, 'api' | 'environmentId'> &
    Partial<Pick<PagePreviewSnapshot, 'schema'>>;
  scope?: 'page' | 'application' | 'debug';
  application?: ApplicationConfig;
  start: (plan: RequestPlan) => void;
  cancel: () => void;
};
export const RequestSetup = ({ snapshot, application, start, cancel, scope = 'page' }: Props) => {
  const { apiLibrary } = useBackendServices();
  const { api } = snapshot;
  const operations = api?.operations ?? [];
  const [mode, setMode] = useState<RequestPlan['mode']>('mock');
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [allowWrites, setAllowWrites] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const roles = application ? authOperationIds(application.auth) : [];
  const allowed = (id: string) => allowsHttp(mode, selected[id]);
  const writes = operations.some(
    (op) => allowed(op.apiId) && !['GET', 'HEAD', 'OPTIONS'].includes(op.method),
  );
  const custom = Object.values(snapshot.schema?.flows ?? {}).some((flow) =>
    Object.values(flow.nodes).some((node) => node.type === 'interfaceRequest' && !node.props.apiId),
  );
  const needsConfirmation = writes || (mode === 'real' && (custom || scope === 'application'));

  // Leaving setup must invalidate pending reads before they can start a session.
  const activeSetup = useRef(false);
  useEffect(() => {
    activeSetup.current = true;
    return () => {
      activeSetup.current = false;
    };
  }, []);

  // Load names on demand. Only selected response bodies enter the preview frame.
  useEffect(() => {
    if (!api) return;
    let active = true;
    void apiLibrary
      .installed(api.projectId)
      .then(async (installed) => {
        if (!installed || installed.snapshotId !== api.snapshotId)
          throw new Error('应用接口已更新，请刷新预览');
        const scopes = api.operations.map(({ apiId }) => {
          const { service, operation } = operationSource(installed, apiId);
          if (!service.source) return { apiId };
          const { apiProjectId, serviceId } = service.source;
          const scope = {
            apiProjectId,
            serviceId,
            operationKey: operation.operationKey,
            application: { projectId: api.projectId, snapshotId: api.snapshotId, apiId },
          };
          return { apiId, scope };
        });
        for (const { apiId, scope } of scopes) {
          if (!active) return;
          const data: Choice = { scope, items: [] };
          if (scope) {
            try {
              data.items = await apiLibrary.scenarios(scope);
            } catch {
              data.unavailable = true;
            }
          }
          if (active) setChoices((previous) => ({ ...previous, [apiId]: data }));
        }
      })
      .catch((reason) => {
        if (active) setError(errorMessage(reason, '接口读取失败'));
      });
    return () => {
      active = false;
    };
  }, [api, apiLibrary]);

  const launch = async () => {
    setBusy(true);
    setError('');
    try {
      if (mode === 'mixed' && roles.some(allowed) && !roles.every(allowed))
        throw new Error('登录、刷新、用户信息和退出接口需一起放行，或全部使用模拟会话。');
      const plan = await prepareRequestPlan(apiLibrary, { api, mode, choices, selected });
      if (activeSetup.current) start(plan);
    } catch (reason) {
      setError(errorMessage(reason, '无法准备预览，会话未启动'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={
        scope === 'debug'
          ? ''
          : 'absolute inset-0 z-50 overflow-auto bg-background p-4 text-foreground'
      }
    >
      <section
        aria-label='预览请求设置'
        className='mx-auto mt-4 max-w-2xl space-y-4 rounded-xl border p-5 text-sm shadow-sm'
      >
        <h2 className='text-base font-semibold'>选择本次请求方式</h2>
        <fieldset disabled={busy} className='min-w-0 space-y-4'>
          <div className='flex flex-wrap gap-2'>
            {(Object.keys(modes) as RequestPlan['mode'][]).map((key) => (
              <Button
                key={key}
                size='sm'
                variant={mode === key ? 'default' : 'outline'}
                aria-pressed={mode === key}
                onClick={() => {
                  setMode(key);
                  setSelected({});
                  setAllowWrites(false);
                  setError('');
                }}
              >
                {modes[key]}
              </Button>
            ))}
          </div>
          <p className='text-muted-foreground'>
            {mode === 'real'
              ? '确认后，初始化和页面请求将直接访问预览环境。自定义 HTTP 也将使用实际地址。'
              : '未选择场景的请求和自定义 HTTP 会被拦截。混合调试只放行逐项选择的真实接口。'}{' '}
            自定义脚本和第三方组件自行联网不受此设置控制。
          </p>
          {operations.map((op) => {
            const { apiId, serviceId } = op;
            const endpoints = api?.services.find((s) => s.serviceId === serviceId)?.endpoints;
            const endpoint =
              endpoints?.find((e) => e.environmentId === snapshot.environmentId) ??
              endpoints?.find((e) => e.environmentId === 'default');
            const choice = choices[apiId];
            return (
              <div key={apiId} className='space-y-2 border-t pt-3'>
                <div className='break-all font-mono'>
                  {op.method} {op.path} {roles.includes(apiId) && '· 认证接口'}
                </div>
                <div className='break-all text-xs text-muted-foreground'>
                  预览地址 {endpoint?.baseUrl ?? '未配置'}
                  {choice?.unavailable && ' · 中心场景不可用'}
                </div>
                {mode !== 'real' && (
                  <select
                    aria-label={op.method + ' ' + op.path + ' 场景'}
                    className='w-full rounded-md border bg-background p-2'
                    value={selected[apiId] ?? ''}
                    onChange={(e) => {
                      setSelected({ ...selected, [apiId]: e.target.value });
                      setAllowWrites(false);
                    }}
                  >
                    <option value=''>拦截请求</option>
                    <option value='model'>按应用模型临时合成</option>
                    {choice?.items.map((item) => (
                      <option key={item.scenarioId} disabled={!item.valid} value={item.scenarioId}>
                        {item.name}
                        {item.valid ? '' : '（已失效）'}
                      </option>
                    ))}
                    {mode === 'mixed' && <option value='http'>允许此接口真实联网</option>}
                  </select>
                )}
              </div>
            );
          })}
          {(custom || scope === 'application') && (
            <p className='break-all'>
              自定义 HTTP 基址 {application?.request.baseURL || '由节点动态指定'}
              。请核对节点实际地址。
            </p>
          )}
          {needsConfirmation && (
            <label className='flex items-start gap-2'>
              <input
                type='checkbox'
                checked={allowWrites}
                onChange={(e) => setAllowWrites(e.target.checked)}
              />
              允许所选真实写操作或自定义请求，可能修改业务数据
            </label>
          )}
        </fieldset>
        {error && (
          <p role='alert' className='text-destructive'>
            {error}
          </p>
        )}
        <div className='flex flex-wrap justify-end gap-2'>
          <Button variant='outline' onClick={cancel}>
            {scope === 'debug' ? '取消' : '退出预览'}
          </Button>
          <Button
            disabled={busy || (needsConfirmation && !allowWrites)}
            onClick={() => void launch()}
          >
            {mode === 'real' ? '确认真实联调' : scope === 'debug' ? '开始调试' : '开始预览'}
          </Button>
        </div>
      </section>
    </div>
  );
};
