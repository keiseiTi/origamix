import { useState } from 'react';
import { Button } from '@origamix/ui';
import { Download } from 'lucide-react';
import type { ApiExportRequest, ApiCenterResponse } from '@origamix/shared';
import { useBackendServices } from '@/services/context';
import { errorMessage } from '@/lib/error-message';
import type { Context } from './workspace';

const download = (name: string, text: string) => {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
export const ExportPanel = ({ project, service, view, access }: Context) => {
  const { apiLibrary } = useBackendServices();
  const [scope, setScope] = useState(view.selected.length ? '所选接口' : '当前服务');
  const [target, setTarget] = useState<ApiExportRequest['target']>('3.2');
  const [format, setFormat] = useState<'json' | 'yaml'>('json');
  const [flags, setFlags] = useState({
    examples: false,
    addresses: false,
    scenarios: false,
    merge: false,
  });
  const [result, setResult] = useState<ApiCenterResponse['export']>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const native = target === 'native';
  const prepare = async () => {
    setBusy(true);
    setError('');
    setResult(undefined);
    try {
      const keys = service.operations
        .filter((o) => o.folder === view.folder || o.folder.startsWith(view.folder + '/'))
        .map((o) => o.operationKey);
      const data = await apiLibrary.export({
        apiProjectId: project.apiProjectId,
        revision: project.revision,
        serviceId: scope === '整个项目' ? undefined : service.serviceId,
        operationKeys:
          scope === '所选接口' ? view.selected : scope === '当前目录' ? keys : undefined,
        target,
        format: native ? 'json' : format,
        ...flags,
        scenarios: native && flags.scenarios,
        merge: !native && scope === '整个项目' && flags.merge,
      });
      setResult(data);
    } catch (e) {
      setError(errorMessage(e, '导出失败'));
    } finally {
      setBusy(false);
    }
  };
  const labels = {
    examples: '包含示例',
    addresses: '包含服务地址',
    scenarios: '包含脱敏场景',
    merge: '合并服务',
  };
  return (
    <fieldset
      className='min-w-0 space-y-4 rounded-xl border p-4 text-sm'
      disabled={busy}
      onChange={() => {
        setResult(undefined);
        setError('');
      }}
    >
      <div className='flex flex-wrap items-center gap-2'>
        <select
          aria-label='导出范围'
          className='rounded-md border bg-background p-2'
          value={scope}
          onChange={(e) => setScope(e.target.value)}
        >
          {['当前服务', '整个项目', '当前目录', '所选接口'].map((s) => (
            <option
              key={s}
              disabled={
                (s === '当前目录' && !view.folder) || (s === '所选接口' && !view.selected.length)
              }
            >
              {s}
            </option>
          ))}
        </select>
        <select
          aria-label='目标规范'
          className='rounded-md border bg-background p-2'
          value={target}
          onChange={(e) => setTarget(e.target.value as typeof target)}
        >
          <option value='native'>Origamix API JSON</option>
          <option value='3.2'>OpenAPI 3.2.1</option>
          <option value='3.1'>OpenAPI 3.1.2</option>
          <option value='3.0'>OpenAPI 3.0.4</option>
          <option value='2.0'>Swagger 2.0</option>
        </select>
        {!native && (
          <select
            aria-label='文件格式'
            className='rounded-md border bg-background p-2'
            value={format}
            onChange={(e) => setFormat(e.target.value === 'yaml' ? 'yaml' : 'json')}
          >
            <option value='json'>JSON</option>
            <option value='yaml'>YAML</option>
          </select>
        )}
      </div>
      <div className='flex flex-wrap gap-4'>
        {(Object.keys(flags) as (keyof typeof flags)[]).map((key) => {
          if (
            (key === 'merge' && (native || scope !== '整个项目')) ||
            (key === 'scenarios' && (!native || !access.use))
          )
            return null;
          return (
            <label key={key} className='flex items-center gap-2'>
              <input
                type='checkbox'
                checked={flags[key]}
                onChange={(e) => setFlags({ ...flags, [key]: e.target.checked })}
              />
              {labels[key]}
            </label>
          );
        })}
      </div>
      <p className='text-xs text-muted-foreground'>
        只导出已保存的内容。选择原生格式可在新项目中复制目录与模型。下载前请核对脱敏结果。
      </p>
      <Button onClick={() => void prepare()}>检查导出</Button>
      {error && (
        <p role='alert' className='break-all text-destructive'>
          {error}
        </p>
      )}
      {result?.warnings.map((warning, i) => (
        <p key={i} className='break-all'>
          {warning}
        </p>
      ))}
      {result?.files.map((file) => (
        <div key={file.name} className='space-y-2 border-t pt-3'>
          <Button variant='outline' onClick={() => download(file.name, file.text)}>
            <Download />
            {file.name}
          </Button>
          <details>
            <summary className='cursor-pointer'>查看文件内容</summary>
            <pre className='max-h-72 overflow-auto text-xs'>{file.text}</pre>
          </details>
        </div>
      ))}
    </fieldset>
  );
};
