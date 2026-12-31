import { useEffect, useRef, useState } from 'react';
import { compileApiSnapshot, browserApiHost, inspectApiDocument } from '@origamix/api-core';
import { createRequestClient, type RequestTransport } from '@origamix/runtime';
import { Button, Textarea } from '@origamix/ui';
import { errorMessage } from '@/lib/error-message';
import { pretty, type Service } from './workspace';
import { debugBody, readDebugResponse, redact, safeHeaders, safeUrl } from './debug-http';

export const OperationRunner = ({
  service,
  pointer,
  document,
}: {
  service: Service;
  pointer: string;
  document: Record<string, unknown>;
}) => {
  const [index, setIndex] = useState(0);
  const [input, setInput] = useState('{"path":{},"query":{},"header":{}}');
  const [preview, setPreview] = useState('');
  const [output, setOutput] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [],
  );
  const reset = () => {
    setPreview('');
    setOutput('');
  };
  const run = async (send: boolean) => {
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setOutput('');
    let client: ReturnType<typeof createRequestClient> | undefined;
    try {
      const baseUrl = service.environments[index]?.baseUrl;
      if (!baseUrl || new URL(baseUrl).origin === location.origin)
        throw new Error('请先配置独立业务环境');
      const { modelPointers } = inspectApiDocument(document);
      const { manifest, bindings } = await compileApiSnapshot(
        {
          version: 1,
          projectId: 'project_debug',
          snapshotId: 'draft',
          revision: 1,
          services: [
            {
              serviceId: service.serviceId,
              name: service.name,
              auth: 'none',
              document,
              responsePolicy: {},
              endpoints: [{ environmentId: 'default', baseUrl }],
              models: modelPointers.map((pointer, i) => ({
                pointer,
                revision: 1,
                modelId: 'model_' + i,
              })),
              operations: [{ pointer, apiId: 'draft', operationKey: 'draft', revision: 1 }],
            },
          ],
        },
        browserApiHost,
      );
      const ability = bindings.operations[0]!.capabilities.debug;
      if (!ability.supported) throw new Error(ability.message);
      const transport: RequestTransport = async (url, options) => {
        const { method, body, headers } = options;
        if (new URL(url).origin !== new URL(baseUrl).origin)
          throw new Error('请求地址与所选环境不一致');
        const request = pretty({
          method,
          url: safeUrl(url),
          headers: safeHeaders(new Headers(headers)),
          body: debugBody(body),
        });
        controller.signal.throwIfAborted();
        if (!send) {
          setPreview(request);
          return new Response(null, { status: 204 });
        }
        if (preview !== request) throw new Error('请重新检查请求');
        const start = performance.now();
        const result = await fetch(url, {
          ...options,
          credentials: 'omit',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
        });
        const { text, response } = await readDebugResponse(result);
        if (active.current === controller)
          setOutput(
            pretty({
              status: response.status,
              elapsedMs: Math.round(performance.now() - start),
              headers: safeHeaders(response.headers),
            }) +
              '\n' +
              redact(text),
          );
        return response;
      };
      client = createRequestClient(undefined, {
        api: manifest,
        transport,
        preview: { workbenchOrigin: location.origin },
      });
      const result = await client.apiRequest('draft', JSON.parse(input), controller.signal);
      if (!result.ok && result.status === 0) throw new Error(result.error);
    } catch (e) {
      if (active.current === controller) setOutput(errorMessage(e, '请求失败'));
    } finally {
      client?.dispose();
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  };
  if (!service.environments.length) return <p>请先在「服务与环境」添加调试地址。</p>;
  return (
    <div className='space-y-3 text-sm'>
      <select
        aria-label='调试环境'
        className='max-w-full rounded border bg-background p-2'
        value={index}
        disabled={busy}
        onChange={(e) => {
          setIndex(Number(e.target.value));
          reset();
        }}
      >
        {service.environments.map((env, i) => (
          <option key={env.name} value={i}>
            {env.name} · {env.baseUrl}
          </option>
        ))}
      </select>
      <Textarea
        aria-label='临时请求输入'
        className='min-h-24 font-mono text-xs'
        disabled={busy}
        value={input}
        onChange={(e) => {
          setInput(e.target.value);
          reset();
        }}
      />
      <p>
        临时输入支持 path、query、header、body 和
        mediaType。不会携带工作台凭据。真实写入立即生效，取消无法撤销。
      </p>
      <Button variant='outline' disabled={busy} onClick={() => void run(false)}>
        检查请求
      </Button>
      {preview && (
        <pre className='max-h-48 overflow-auto rounded bg-muted p-3 text-xs'>{preview}</pre>
      )}
      {busy ? (
        <Button onClick={() => active.current?.abort()}>取消请求</Button>
      ) : (
        preview && <Button onClick={() => void run(true)}>发送真实请求</Button>
      )}
      {output && (
        <pre role='status' className='max-h-80 overflow-auto rounded bg-muted p-3 text-xs'>
          {output}
        </pre>
      )}
    </div>
  );
};
