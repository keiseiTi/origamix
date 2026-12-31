import { useState } from 'react';
import { Button, Input } from '@origamix/ui';
import { Link2 } from 'lucide-react';
import type { ApiSnapshot } from '@origamix/shared';
import type { Context } from './workspace';

export const InstallForm = ({
  project,
  preview,
  installed,
  operationKeys,
  projectId,
  canInstall,
}: Pick<Context, 'project' | 'preview'> & {
  installed: ApiSnapshot | null | undefined;
  operationKeys: string[];
  projectId: string;
  canInstall: boolean;
}) => {
  const { apiProjectId, revision } = project;
  const [baseUrl, setBaseUrl] = useState('/');
  const [previewUrl, setPreviewUrl] = useState('');
  const [inherit, setInherit] = useState(false);
  const [dataPath, setDataPath] = useState('');
  const [successPath, setSuccessPath] = useState('');
  const [successValue, setSuccessValue] = useState('0');
  const [messagePath, setMessagePath] = useState('');
  return (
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
          <input type='checkbox' checked={inherit} onChange={(e) => setInherit(e.target.checked)} />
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
