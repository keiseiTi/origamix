import { useEffect, useRef, useState } from 'react';
import { Button, Textarea } from '@origamix/ui';
import { compileInstallation } from '@origamix/api-core';
import { debugManifest } from './debug-manifest';
import { createRequestClient, type RequestClient } from '@origamix/runtime';
import type { ApiSnapshot, ProjectApiOperation, ProjectApiDocument } from '@origamix/shared';
import { useBackendServices } from '@/services/context';

type Props = {
  doc: ProjectApiDocument | ApiSnapshot;
  environmentId: string;
  op: Pick<ProjectApiOperation, 'apiId' | 'serviceId' | 'path'> & { method: string };
  sessionRef: { current?: RequestClient };
};

export const DebugRequest = ({ doc, op, environmentId, sessionRef }: Props) => {
  const { projectsService } = useBackendServices();
  const [text, setText] = useState(() =>
    JSON.stringify(
      {
        path: Object.fromEntries(
          Array.from(op.path.matchAll(/[{]([^{}]+)[}]/g), (m) => [m[1], '']),
        ),
        query: {},
        header: {},
        ...(['GET', 'HEAD', 'DELETE', 'OPTIONS'].includes(op.method) ? {} : { body: {} }),
      },
      null,
      2,
    ),
  );
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  const service = doc.services.find((s) => s.serviceId === op.serviceId);
  const installed = 'snapshotId' in doc;
  const base =
    service?.endpoints.find((e) => e.environmentId === environmentId)?.baseUrl ??
    (installed
      ? service?.endpoints.find((e) => e.environmentId === 'default')?.baseUrl
      : undefined);

  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [],
  );

  const send = async () => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setResult('');
    try {
      const data = JSON.parse(text);
      if (
        !data ||
        typeof data !== 'object' ||
        Array.isArray(data) ||
        Object.keys(data).some(
          (k) => !['path', 'query', 'header', 'body', 'mediaType', 'queryString'].includes(k),
        ) ||
        ['path', 'query', 'header'].some(
          (k) => k in data && (!data[k] || typeof data[k] !== 'object' || Array.isArray(data[k])),
        )
      )
        throw new Error('请检查参数分组');
      if (!sessionRef.current?.apiMethod(op.apiId)) {
        sessionRef.current?.dispose();
        const api = installed
          ? (await compileInstallation(doc)).manifest
          : await debugManifest(
              doc,
              doc.operations.find((item) => item.apiId === op.apiId)!,
            );
        const { application } = await projectsService.settings(doc.projectId);
        controller.signal.throwIfAborted();
        // Never initialize project code in the trusted workbench.
        sessionRef.current = createRequestClient(application, {
          api,
          environmentId,
          preview: { workbenchOrigin: location.origin },
        });
      }
      const response = await sessionRef.current.apiRequest(op.apiId, data, controller.signal);
      if (active.current === controller)
        setResult(JSON.stringify(response, null, 2).slice(0, 65536));
    } catch (e) {
      if (active.current === controller)
        setResult(
          controller.signal.aborted
            ? '请求已取消，服务端可能已处理'
            : e instanceof SyntaxError
              ? '请填写有效 JSON'
              : e instanceof Error
                ? e.message
                : '请求失败',
        );
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  };

  return (
    <details className='mb-4 space-y-3 rounded-lg border p-3'>
      <summary className='cursor-pointer text-sm font-medium'>
        接口调试 ·{' '}
        {installed
          ? '预览环境'
          : (doc.environments.find((e) => e.environmentId === environmentId)?.name ?? '未选择环境')}
      </summary>
      <p className='break-all font-mono text-xs'>
        {op.method} {base?.replace(/\/$/, '') ?? '未配置'}
        {op.path}
      </p>
      <p className='text-xs text-muted-foreground'>
        仅支持独立 HTTP(S) 服务。参数和响应不保存，最多显示 64K
        字符。登录状态仅在当前窗口的调试环境中保留，不发送浏览器 Cookie。真实写请求会修改业务数据。
      </p>
      <Textarea
        aria-label='临时调试参数'
        autoComplete='off'
        className='h-36 font-mono text-xs'
        disabled={busy}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {busy ? (
        <Button variant='outline' onClick={() => active.current?.abort()}>
          取消请求
        </Button>
      ) : (
        <Button disabled={!base || base.startsWith('/')} onClick={() => void send()}>
          发送真实请求
        </Button>
      )}
      {result && (
        <pre role='status' className='max-h-72 overflow-auto rounded bg-muted p-3 text-xs'>
          {result}
        </pre>
      )}
    </details>
  );
};
