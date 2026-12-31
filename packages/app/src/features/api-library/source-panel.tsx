import { useState, useMemo } from 'react';
import { Button, Input, Textarea } from '@origamix/ui';
import { inspectApiDocument } from '@origamix/api-core';
import type { ApiCenterResponse, ApiChangeRequest, ApiSnapshot } from '@origamix/shared';
import { Archive, FileInput, Link2 } from 'lucide-react';

type Props = {
  text: string;
  setText: (value: string) => void;
  source: ApiCenterResponse['read'];
  preview: (change: ApiChangeRequest) => void;
  projectId: string;
  installed: ApiSnapshot | null | undefined;
  editable: boolean;
};
export const SourcePanel = ({
  text,
  setText,
  source,
  preview,
  projectId,
  installed,
  editable,
}: Props) => {
  const { project, archived } = source;
  const { apiProjectId, revision } = project;
  const service = project.services[0];
  const { operations } = useMemo(() => inspectApiDocument(service.document), [service.document]);
  const [importing, setImporting] = useState((!!text || !operations.size) && !archived);
  const [fileError, setFileError] = useState('');
  const [reading, setReading] = useState(false);
  const importFile = async (file: File) => {
    setFileError('');
    if (file.size > 1024 * 1024) {
      setFileError('请选择不超过 1 MiB 的规范文件');
      return;
    }
    setReading(true);
    try {
      setText(await file.text());
    } catch {
      setFileError('无法读取文件，请重新选择');
    } finally {
      setReading(false);
    }
  };
  const [selected, setSelected] = useState<string[]>([]);
  const [baseUrl, setBaseUrl] = useState('/');
  const [previewUrl, setPreviewUrl] = useState('');
  const [inherit, setInherit] = useState(false);
  const [dataPath, setDataPath] = useState('');
  const [successPath, setSuccessPath] = useState('');
  const [successValue, setSuccessValue] = useState('0');
  const [messagePath, setMessagePath] = useState('');
  const linked = new Set(
    installed?.services
      .filter((s) => s.source?.apiProjectId === apiProjectId)
      .flatMap((s) => s.operations.map((op) => op.operationKey)),
  );
  const operationKeys = selected.filter((key) => !linked.has(key));
  const canInstall = editable && !!projectId && installed !== undefined && !archived;
  return (
    <section className='min-w-0 space-y-5'>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <div className='min-w-0'>
          <h2 className='break-all text-lg font-semibold'>{project.name}</h2>
          <p className='text-sm text-muted-foreground'>
            {service.name} · 修订 {revision} · {operations.size} 个接口{archived ? ' · 已归档' : ''}
          </p>
        </div>
        {!archived && (
          <div className='flex gap-2'>
            <Button variant='outline' size='sm' onClick={() => setImporting(!importing)}>
              <FileInput />
              {importing ? '收起导入' : '导入规范'}
            </Button>
            <Button
              variant='ghost'
              size='sm'
              onClick={() => preview({ kind: 'archive', apiProjectId, revision })}
            >
              <Archive />
              归档
            </Button>
          </div>
        )}
      </div>
      {importing && (
        <div className='space-y-3 rounded-xl border bg-muted/30 p-4'>
          <label className='block text-sm font-medium' htmlFor='api-text'>
            OpenAPI 或 Swagger 文档
          </label>
          <input
            type='file'
            accept='.yaml,.yml,.json'
            aria-label='选择规范文件'
            className='block max-w-full text-xs text-muted-foreground file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-2 file:text-foreground'
            disabled={reading}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void importFile(file);
            }}
          />
          {fileError && (
            <p role='alert' className='text-sm text-destructive'>
              {fileError}
            </p>
          )}
          <Textarea
            disabled={reading}
            id='api-text'
            className='min-h-44 font-mono text-xs'
            placeholder='粘贴 JSON 或 YAML'
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <div className='flex flex-wrap items-center justify-between gap-3'>
            <p className='text-xs text-muted-foreground'>
              导入前请移除凭据和真实业务数据。已有应用不会自动更新。
            </p>
            <Button
              disabled={reading || !text.trim()}
              onClick={() => preview({ kind: 'import', apiProjectId, revision, text })}
            >
              预览导入
            </Button>
          </div>
        </div>
      )}
      {!operations.size && !importing && (
        <p className='text-sm text-muted-foreground'>当前服务还没有接口。</p>
      )}
      {!!operations.size && (
        <div className='divide-y rounded-xl border'>
          {service.operations.map(({ operationKey, pointer }) => {
            const op = operations.get(pointer);
            if (!op)
              return (
                <p key={pointer} role='alert'>
                  找不到操作 {pointer}
                </p>
              );
            const title = op.definition.summary ?? op.definition.operationId;
            const exists = linked.has(operationKey);
            return (
              <label
                className='flex flex-wrap items-center gap-3 px-4 py-3 text-sm hover:bg-muted/40'
                key={operationKey}
              >
                <input
                  type='checkbox'
                  disabled={exists || archived}
                  checked={exists || selected.includes(operationKey)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, operationKey]
                        : selected.filter((key) => key !== operationKey),
                    )
                  }
                />
                <span className='rounded-md bg-muted px-2 py-1 font-mono text-xs font-semibold'>
                  {op.method}
                </span>
                <span className='break-all font-mono'>{op.path}</span>
                <span className='min-w-0 flex-1 truncate text-muted-foreground'>
                  {typeof title === 'string' ? title : ''}
                </span>
                {exists && <span className='text-xs text-muted-foreground'>已关联</span>}
              </label>
            );
          })}
        </div>
      )}
      {!!operations.size && !archived && (
        <div className='flex flex-wrap items-end gap-3'>
          <label className='min-w-0 flex-1 space-y-1 text-sm'>
            应用服务地址
            <Input
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder='/api'
            />
          </label>
          <label className='min-w-0 flex-1 space-y-1 text-sm'>
            预览与调试地址
            <Input
              value={previewUrl}
              placeholder='默认使用构建地址'
              onChange={(event) => setPreviewUrl(event.target.value)}
            />
          </label>
          <details className='w-full space-y-3 text-sm'>
            <summary className='cursor-pointer'>响应提取与业务认证</summary>
            <p className='text-muted-foreground'>
              字段用 JSON Pointer 表示。留空时使用整个响应，按 HTTP 状态判断成功。
            </p>
            <div className='grid gap-3 sm:grid-cols-2'>
              <label>
                数据路径
                <Input
                  placeholder='/data'
                  value={dataPath}
                  onChange={(e) => setDataPath(e.target.value)}
                />
              </label>
              <label>
                错误信息路径
                <Input
                  placeholder='/message'
                  value={messagePath}
                  onChange={(e) => setMessagePath(e.target.value)}
                />
              </label>
              <label>
                业务状态路径
                <Input
                  placeholder='/code'
                  value={successPath}
                  onChange={(e) => setSuccessPath(e.target.value)}
                />
              </label>
              <label>
                成功值（数字、布尔值或字符串）
                <Input
                  disabled={!successPath}
                  value={successValue}
                  onChange={(e) => setSuccessValue(e.target.value)}
                />
              </label>
            </div>
            <label className='flex items-center gap-2'>
              <input
                type='checkbox'
                checked={inherit}
                onChange={(e) => setInherit(e.target.checked)}
              />
              允许以上地址继承应用业务认证和公共请求头
            </label>
          </details>
          <Button
            disabled={!canInstall || !operationKeys.length || !baseUrl.trim()}
            onClick={() =>
              preview({
                kind: 'install',
                apiProjectId,
                revision,
                operationKeys,
                projectId,
                installedRevision: installed?.revision ?? 0,
                baseUrl: baseUrl.trim(),
                previewUrl: previewUrl.trim() || undefined,
                auth: inherit ? 'inherit' : 'none',
                responsePolicy: {
                  dataPath: dataPath.trim() || undefined,
                  messagePath: messagePath.trim() || undefined,
                  success: successPath.trim()
                    ? { path: successPath.trim(), values: [parseSuccess(successValue)] }
                    : undefined,
                },
              })
            }
          >
            <Link2 />
            预览关联（{operationKeys.length}）
          </Button>
          {!canInstall && (
            <p className='w-full text-xs text-muted-foreground'>请选择有编辑权限的应用后再关联。</p>
          )}
        </div>
      )}
    </section>
  );
};

const parseSuccess = (value: string) => {
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed === 'boolean' || typeof parsed === 'string' || typeof parsed === 'number')
      return parsed;
  } catch {
    /* Unquoted text is a string. */
  }
  return value;
};
