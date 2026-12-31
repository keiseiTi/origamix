import { useEffect, useRef, useState } from 'react';
import { Button, Input, Textarea } from '@origamix/ui';
import { planImport } from '@origamix/api-core';
import { errorMessage } from '@/lib/error-message';
import { readSpec } from './read-spec';
import type { Context } from './workspace';

type Plan = Awaited<ReturnType<typeof planImport>>;
export const ImportPanel = ({ project, service, view, patch, preview }: Context) => {
  const { text, sourceName } = view;
  const [url, setUrl] = useState('');
  const [plan, setPlan] = useState<Plan>();
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef(new AbortController());
  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    return () => controller.abort();
  }, []);
  const update = (text: string) => {
    setPlan(undefined);
    patch({ text });
    setError('');
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(errorMessage(e, '读取失败，请检查跨域设置或改用文件导入'));
    } finally {
      setBusy(false);
    }
  };
  const analyze = async () => {
    const next = await planImport(service, text, sourceName);
    setPicks(
      Object.fromEntries(
        next.rows.map(({ op, status, prior }) => [
          op.pointer,
          status === '新增' ? 'new' : status === '更新' ? (prior?.operationKey ?? '') : '',
        ]),
      ),
    );
    setPlan(next);
  };
  const base = { apiProjectId: project.apiProjectId, revision: project.revision };
  const selections = plan?.rows.flatMap(({ op }) => {
    const target = picks[op.pointer];
    return target ? [{ pointer: op.pointer, ...(target === 'new' ? {} : { target }) }] : [];
  });
  const native = /"format"\s*:\s*"origamix\.api"/.test(text);
  return (
    <fieldset
      disabled={busy}
      className='min-w-0 space-y-3 rounded-xl border bg-muted/20 p-4 text-sm'
    >
      <div className='flex flex-wrap items-center gap-2'>
        <input
          type='file'
          accept='.yaml,.yml,.json'
          aria-label='选择规范文件'
          className='max-w-full text-xs file:mr-2 file:rounded-md file:border file:bg-background file:px-3 file:py-2'
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file)
              void run(async () => {
                if (file.size > 1048576) throw new Error('文件不能超过 1 MiB');
                const value = await file.text();
                if (!active.current.signal.aborted) update(value);
              });
          }}
        />
        <Input
          className='min-w-36 flex-1'
          aria-label='公开 HTTPS 地址'
          placeholder='https://…/openapi.yaml'
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <Button
          variant='outline'
          disabled={!url}
          onClick={() =>
            void run(async () => {
              const value = await readSpec(url, active.current.signal);
              if (!active.current.signal.aborted) update(value);
            })
          }
        >
          读取地址
        </Button>
      </div>
      <label htmlFor='api-text'>OpenAPI、Swagger 或 Origamix API JSON</label>
      <Textarea
        id='api-text'
        className='mt-2 h-44 font-mono text-xs'
        value={text}
        onChange={(e) => update(e.target.value)}
        placeholder='粘贴 JSON 或 YAML，请先移除凭据和真实数据'
      />
      {!native && (
        <div className='flex flex-wrap items-center gap-2'>
          <Input
            aria-label='来源名称'
            className='w-44'
            value={sourceName}
            onChange={(e) => {
              setPlan(undefined);
              patch({ sourceName: e.target.value });
            }}
          />
          <span className='text-xs text-muted-foreground'>重复导入使用同一来源名称</span>
          <Button
            variant='outline'
            disabled={!text || !sourceName.trim()}
            onClick={() => void run(analyze)}
          >
            分析差异
          </Button>
        </div>
      )}
      {plan && (
        <div className='space-y-2'>
          <Button
            variant='outline'
            size='sm'
            onClick={() =>
              setPicks(
                Object.fromEntries(
                  plan.rows.filter((r) => r.status === '新增').map((r) => [r.op.pointer, 'new']),
                ),
              )
            }
          >
            仅新增
          </Button>
          {plan.incoming.diagnostics.map((d) => (
            <p key={d.pointer}>
              {d.pointer} · {d.message}
            </p>
          ))}
          {plan.rows.map(({ op, diagnostic, status, candidates, changes }) => (
            <div key={op.pointer} className='flex flex-wrap items-center gap-2 border-t py-2'>
              <span className='min-w-0 flex-1 break-all'>
                {status} · {op.method} {op.path}
              </span>
              {diagnostic ? (
                <span className='text-destructive'>{diagnostic}</span>
              ) : (
                <select
                  aria-label={op.pointer + ' 处理方式'}
                  className='max-w-full rounded border bg-background p-2'
                  value={picks[op.pointer] ?? ''}
                  onChange={(e) => setPicks({ ...picks, [op.pointer]: e.target.value })}
                >
                  <option value=''>跳过</option>
                  {!candidates.length && <option value='new'>新增</option>}
                  {candidates.map((c) => (
                    <option key={c.operationKey} value={c.operationKey}>
                      覆盖 {c.pointer}
                    </option>
                  ))}
                </select>
              )}
              {candidates.length > 0 && (
                <details className='w-full'>
                  <summary className='cursor-pointer text-xs'>比较本地与来源</summary>
                  {!!changes.length && (
                    <ul className='max-h-40 overflow-auto break-all text-xs'>
                      {changes.map(({ pointer, impact }) => (
                        <li key={impact + pointer}>
                          {{ description: '文档', call: '调用', reauthorize: '认证或地址' }[impact]}{' '}
                          · {pointer}
                        </li>
                      ))}
                    </ul>
                  )}
                  <pre className='max-h-56 overflow-auto text-xs'>
                    {JSON.stringify(
                      {
                        本地: candidates.map(
                          (c) =>
                            service.document.paths && getDefinition(service.document, c.pointer),
                        ),
                        来源: op.definition,
                      },
                      null,
                      2,
                    )}
                  </pre>
                </details>
              )}
            </div>
          ))}
          {plan.missing.map((item) => (
            <p key={item.pointer}>疑似移除 · 保留 {item.pointer}</p>
          ))}
        </div>
      )}
      {error && (
        <p role='alert' className='break-all text-destructive'>
          {error}
        </p>
      )}
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <span className='text-xs text-muted-foreground'>
          {native
            ? '仅可复制到全新项目，所有标识都会重新生成。'
            : '未选项保留。已有应用不会自动更新。'}
        </span>
        <Button
          disabled={!text.trim() || (!native && !sourceName.trim())}
          onClick={() =>
            preview(
              native
                ? { ...base, kind: 'copy', text }
                : {
                    ...base,
                    kind: 'import',
                    serviceId: service.serviceId,
                    text,
                    sourceName,
                    folder: view.folder || undefined,
                    selections,
                  },
            )
          }
        >
          {native ? '预览复制' : '预览导入'}
        </Button>
      </div>
    </fieldset>
  );
};

const getDefinition = (doc: Record<string, unknown>, pointer: string) =>
  pointer
    .slice(1)
    .split('/')
    .reduce<unknown>(
      (parent, k) =>
        (parent as Record<string, unknown>)[k.replaceAll('~1', '/').replaceAll('~0', '~')],
      doc,
    );
