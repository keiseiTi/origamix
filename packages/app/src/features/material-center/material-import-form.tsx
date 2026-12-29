import { errorMessage } from '@/lib/error-message';
import { Button, Input } from '@origamix/ui';
import { useEffect, useRef, useState } from 'react';
import { parseMaterialImport } from './material-import';
import type { MaterialPackage } from '@origamix/shared';
import { materialSelectClass } from './catalog-view';

interface ImportProps {
  initialSource: string;
  busy: boolean;
  publish: (item: MaterialPackage) => Promise<void>;
  report: (error: string) => void;
}

export const MaterialImportForm = ({ initialSource, busy, publish, report }: ImportProps) => {
  const [source, setSource] = useState(initialSource);
  const fileSelection = useRef(0);
  const [reading, setReading] = useState(false);
  useEffect(
    () => () => {
      fileSelection.current++;
    },
    [],
  );

  const updateSource = (value: string) => {
    fileSelection.current++;
    setReading(false);
    setSource(value);
  };

  const readFile = async (file: File) => {
    const selection = ++fileSelection.current;
    setReading(true);
    report('');
    try {
      const text = await file.text();
      if (selection === fileSelection.current) setSource(text);
    } catch (error) {
      if (selection === fileSelection.current) {
        setSource('');
        report(errorMessage(error, '操作失败'));
      }
    } finally {
      if (selection === fileSelection.current) setReading(false);
    }
  };

  const [format, setFormat] = useState('package');

  return (
    <form
      className='space-y-3 rounded-xl border border-border p-4'
      onSubmit={(e) => {
        e.preventDefault();
        if (busy || reading) return;
        const form = new FormData(e.currentTarget);

        try {
          void publish(parseMaterialImport(form, source));
        } catch (error) {
          report(errorMessage(error, '操作失败'));
        }
      }}
    >
      <select
        className={materialSelectClass}
        name='format'
        value={format}
        disabled={busy}
        onChange={(e) => {
          fileSelection.current++;
          setReading(false);
          setFormat(e.target.value);
        }}
        aria-label='文件类型'
      >
        <option value='package'>物料包 JSON</option>
        <option value='schema'>页面 Schema</option>
        <option value='umd'>UMD 脚本</option>
      </select>
      <input
        className='ml-3 text-sm'
        aria-label='选择文件'
        type='file'
        disabled={busy}
        accept='.json,.js,.umd'
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void readFile(file);
          e.target.value = '';
        }}
      />
      <textarea
        className='block min-h-24 w-full rounded-md border border-border bg-background p-3 font-mono text-xs'
        aria-label='物料内容'
        placeholder='粘贴物料包、页面 Schema 或 UMD 源码'
        value={source}
        disabled={busy}
        onChange={(e) => updateSource(e.target.value)}
        required
      />
      <p className='text-xs text-muted-foreground'>
        {format === 'package'
          ? '编辑 JSON 后请使用新版本号发布，已安装的版本保持不变。'
          : format === 'schema'
            ? '填写名称、标题和版本。可在物料包中继续配置参数。'
            : 'UMD 须通过 module.exports 暴露 register({ React, ReactDOM, dayjs }) 并返回 React 组件，不支持 mount。'}
      </p>
      <div className='grid gap-2 sm:grid-cols-3'>
        {format !== 'package' && (
          <>
            <Input name='name' placeholder='名称，如 sales-card' />
            <Input name='title' placeholder='显示标题' />
            <Input name='version' defaultValue='1.0.0' aria-label='版本' />
            <Input name='description' placeholder='用途说明' />
          </>
        )}
        {format === 'umd' && (
          <>
            <Input name='css' placeholder='组件 CSS（可选）' />
            <Input name='settings' defaultValue='{}' aria-label='默认参数 JSON' />
          </>
        )}
        <Button disabled={busy || reading} type='submit'>
          确认导入
        </Button>
      </div>
    </form>
  );
};
