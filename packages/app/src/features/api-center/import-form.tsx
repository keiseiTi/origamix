import { useState } from 'react';
import { Button, Input, Textarea } from '@origamix/ui';
import type { ApiImportPreview } from '@origamix/shared';
import { useBackendServices } from '@/services/context';
import { readSpecUrl } from '@/services/api-catalog';
import { matchImports, mergeImports } from './changes';
import { type EditProps, selectStyle } from './forms';

type Props = EditProps & { serviceId: string };

const Selection = ({
  doc,
  review,
  error,
  serviceId,
  preview,
  source,
}: Props & { preview: ApiImportPreview; source: string }) => {
  const [{ rows, removed }] = useState(() => matchImports(doc, serviceId, source, preview));
  const [selected, setSelected] = useState(new Map<number, string>());
  const [deletions, setDeletions] = useState(new Set<string>());
  const [tag, setTag] = useState('');
  const tags = [...new Set(rows.flatMap((r) => r.entry.tags))];
  const shown = rows
    .map((row, i) => ({ ...row, i }))
    .filter((r) => !tag || r.entry.tags.includes(tag));
  const selectAll = (checked: boolean) => {
    const next = new Map(selected);
    for (const { i, state, previous } of shown) {
      if (!checked) next.delete(i);
      else if (state === '新增' || state === '修改') next.set(i, previous?.apiId ?? '');
    }
    setSelected(next);
  };

  return (
    <section className='space-y-3'>
      <h3 className='font-medium'>
        {rows.length} 个接口 · {preview.failures.length} 项失败 · {preview.warnings.length} 条提示
      </h3>
      {!!preview.failures.length && (
        <div role='alert' className='text-destructive'>
          存在失败项，已停用移除检测。
          {preview.failures.map((m, i) => (
            <p key={i}>{m}</p>
          ))}
        </div>
      )}
      {!!preview.warnings.length && (
        <details>
          <summary className='cursor-pointer'>查看解析提示</summary>
          {preview.warnings.map((m, i) => (
            <p className='break-all text-xs' key={i}>
              {m}
            </p>
          ))}
        </details>
      )}
      <div className='flex flex-wrap gap-2'>
        <select
          aria-label='筛选导入标签'
          className={selectStyle}
          value={tag}
          onChange={(e) => setTag(e.target.value)}
        >
          <option value=''>全部标签</option>
          {tags.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <Button variant='outline' onClick={() => selectAll(true)}>
          选择本组新增与修改
        </Button>
        <Button variant='ghost' onClick={() => selectAll(false)}>
          取消本组
        </Button>
      </div>
      <div className='max-h-72 divide-y overflow-auto rounded-lg border px-3'>
        {shown.map(({ i, state, entry, previous, choices }) => (
          <div key={i} className='flex flex-wrap items-center gap-2 py-2'>
            <label className='flex min-w-0 flex-1 items-center gap-2 break-all'>
              {state !== '冲突' && (
                <input
                  type='checkbox'
                  checked={selected.has(i)}
                  disabled={state === '未变化'}
                  onChange={(e) => {
                    const next = new Map(selected);
                    if (e.target.checked) next.set(i, previous?.apiId ?? '');
                    else next.delete(i);
                    setSelected(next);
                  }}
                />
              )}
              <span className='shrink-0 text-muted-foreground'>{state}</span> {entry.method}{' '}
              {entry.path} · {entry.name}
            </label>
            {state === '冲突' && (
              <select
                aria-label={'选择匹配目标 ' + entry.path}
                className={selectStyle}
                value={selected.get(i) ?? ''}
                onChange={(e) => {
                  const next = new Map(selected);
                  if (e.target.value) next.set(i, e.target.value);
                  else next.delete(i);
                  setSelected(next);
                }}
              >
                <option value=''>跳过冲突</option>
                {choices.map((o) => (
                  <option key={o.apiId} value={o.apiId}>
                    更新 {o.name} · {o.method} {o.path} ({o.source ?? '手动'})
                  </option>
                ))}
              </select>
            )}
          </div>
        ))}
      </div>
      {removed.map((o) => (
        <label className='flex items-center gap-2' key={o.apiId}>
          <input
            type='checkbox'
            checked={deletions.has(o.apiId)}
            onChange={(e) => {
              const next = new Set(deletions);
              if (e.target.checked) next.add(o.apiId);
              else next.delete(o.apiId);
              setDeletions(next);
            }}
          />
          移除文档中已缺失的接口 · {o.name} {o.method} {o.path}
        </label>
      ))}
      <Button
        disabled={!selected.size && !deletions.size}
        onClick={() => {
          try {
            review(mergeImports(doc, rows, selected, deletions));
          } catch (e) {
            error((e as Error).message);
          }
        }}
      >
        核对 {selected.size + deletions.size} 项变更
      </Button>
    </section>
  );
};

export const ImportForm = (props: Props) => {
  const { doc, serviceId, error } = props;
  const {
    projectsService: { apiCatalog },
  } = useBackendServices();
  const sources = [
    ...new Set(
      doc.operations.flatMap((o) => (o.serviceId === serviceId && o.source ? [o.source] : [])),
    ),
  ];
  const [source, setSource] = useState(sources[0] ?? '默认文档');
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [preview, setPreview] = useState<ApiImportPreview>();
  const [busy, setBusy] = useState(false);
  const parse = async (get: () => Promise<string>) => {
    setBusy(true);
    setPreview(undefined);
    error('');
    try {
      const content = await get();
      if (new Blob([content]).size > 1048576) throw new Error('文件大小不能超过 1 MB');
      setPreview(await apiCatalog.parse(doc.projectId, content));
    } catch (e) {
      error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className='space-y-4'>
      <p className='text-muted-foreground'>
        支持 Swagger 2.0、OpenAPI 3.0 / 3.1 的 JSON 或 YAML，最大 1
        MB。请先移除敏感信息，服务地址单独配置。
      </p>
      <fieldset disabled={busy} className='min-w-0 space-y-3'>
        <label className='block'>
          来源名称（重导入请使用相同名称）
          <Input
            list='api-sources'
            value={source}
            maxLength={100}
            onChange={(e) => {
              setSource(e.target.value);
              setPreview(undefined);
            }}
          />
          <datalist id='api-sources'>
            {sources.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </datalist>
        </label>
        <fieldset disabled={!source.trim()} className='min-w-0 space-y-3'>
          <Input
            aria-label='选择文档并解析'
            type='file'
            accept='.json,.yaml,.yml'
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file)
                void parse(async () => {
                  if (file.size > 1048576) throw new Error('文件大小不能超过 1 MB');
                  return file.text();
                });
            }}
          />
          <div className='flex gap-2'>
            <Input
              aria-label='文档地址'
              placeholder='https://example.com/openapi.json'
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setPreview(undefined);
              }}
            />
            <Button
              variant='outline'
              disabled={!url}
              onClick={() => void parse(() => readSpecUrl(url))}
            >
              从 URL 读取
            </Button>
          </div>
          <div className='flex items-end gap-2'>
            <Textarea
              aria-label='粘贴文档'
              placeholder='也可直接粘贴 JSON 或 YAML'
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setPreview(undefined);
              }}
            />
            <Button
              variant='outline'
              disabled={!text.trim()}
              onClick={() => void parse(async () => text)}
            >
              解析文本
            </Button>
          </div>
        </fieldset>
      </fieldset>
      {busy && <p role='status'>正在解析…</p>}
      {preview && <Selection {...props} preview={preview} source={source.trim()} />}
    </div>
  );
};
