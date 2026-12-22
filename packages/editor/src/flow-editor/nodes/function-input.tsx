import { useState } from 'react';
import type { FunctionValue } from '@origamix/shared';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Input } from '@origamix/ui';
import { Plus, Trash2 } from 'lucide-react';
import { CodeEditor } from '../../components/code-editor';
import { asRecord } from './hyper-value-utils';
import { ContextSourceSelect } from './context-source-select';
import { useFlowEditorSession } from '../flow-editor-context';
import { useContextOptions } from './context-options';

export const FunctionInput = ({
  label,
  data,
  onChange,
}: {
  label: string;
  data: Record<string, unknown>;
  onChange: (value: FunctionValue) => void;
}) => {
  const session = useFlowEditorSession();
  const { application, theme } = session;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<FunctionValue['value']>({
    params: [{ name: '', value: '' }],
    body: '',
  });
  const [error, setError] = useState<string | null>(null);

  const options = useContextOptions(session, open);
  const patchParam = (
    index: number,
    patch: Partial<FunctionValue['value']['params'][number]>,
  ): void =>
    setDraft((current) => ({
      ...current,
      params: current.params.map((param, i) => (i === index ? { ...param, ...patch } : param)),
    }));

  return (
    <>
      {' '}
      <Button
        size='sm'
        variant='outline'
        onClick={() => {
          const value = asRecord(data.value);
          setDraft({
            params:
              Array.isArray(value.params) && value.params.length
                ? structuredClone(value.params)
                : [{ name: '', value: '' }],
            body: String(value.body ?? ''),
          });
          setError(null);
          setOpen(true);
        }}
      >
        编辑{label}函数
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className='flex h-[min(85dvh,760px)] w-[calc(100%-2rem)] max-w-4xl flex-col overflow-hidden sm:max-w-4xl'>
          <DialogHeader>
            <DialogTitle>{label} · 函数配置</DialogTitle>
          </DialogHeader>
          <div className='max-h-64 shrink-0 space-y-2 overflow-auto'>
            {draft.params.map((param, index) => (
              <div
                key={index}
                className='grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 rounded-lg border border-border bg-muted/20 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,160px)_auto]'
              >
                <div className='col-span-2 min-w-0 sm:col-span-1'>
                  <ContextSourceSelect
                    label={`参数 ${index + 1} 来源`}
                    value={param.value}
                    options={options}
                    onChange={(value) => {
                      const option = options.find((option) => option.value === value);
                      patchParam(index, { value, ...(option ? { name: option.name } : {}) });
                    }}
                  />
                </div>
                <Input
                  aria-label={`参数 ${index + 1} 名称`}
                  placeholder='参数名（可修改）'
                  value={param.name}
                  onChange={(event) => patchParam(index, { name: event.target.value })}
                />
                <div className='flex items-center gap-1'>
                  <Button
                    variant='ghost'
                    size='icon-sm'
                    aria-label={`在参数 ${index + 1} 后添加参数`}
                    title='添加参数'
                    onClick={() =>
                      setDraft((current) => ({
                        ...current,
                        params: [
                          ...current.params.slice(0, index + 1),
                          { name: '', value: '' },
                          ...current.params.slice(index + 1),
                        ],
                      }))
                    }
                  >
                    <Plus size={14} />
                  </Button>
                  {draft.params.length > 1 && (
                    <Button
                      variant='ghost'
                      size='icon-sm'

                      aria-label={`删除参数 ${index + 1}`}
                      onClick={() =>
                        setDraft((current) => ({
                          ...current,
                          params: current.params.filter((_, i) => i !== index),
                        }))
                      }
                    >
                      <Trash2 size={14} />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <p className='text-xs text-muted-foreground'>
            {application
              ? '参数可引用 app.变量名 或 result.前序节点ID。'
              : '参数可引用 app.变量名 或 global.变量名。'}
            自定义 JS 节点可调用 app.store 和 app.auth。
          </p>
          <CodeEditor
            theme={theme}
            ariaLabel={`${label}函数体`}
            className='min-h-48 flex-1'
            language='javascript'
            value={draft.body}
            onChange={(body) => setDraft((current) => ({ ...current, body }))}
          />
          {error && (
            <p role='alert' className='text-xs text-destructive'>
              {error}
            </p>
          )}
          <div className='flex justify-end gap-2'>
            <Button variant='outline' onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button
              onClick={() => {
                const params = draft.params.filter(
                  (param) => param.name.trim() || param.value.trim(),
                );
                const names = params.map((param) => param.name);
                if (
                  names.some((name) => !/^[A-Za-z_$][\w$]*$/.test(name)) ||
                  new Set(names).size !== names.length ||
                  params.some(
                    (param) => !/^(state|app|event|global|result|method)\..+/.test(param.value),
                  )
                ) {
                  setError('请填写唯一的有效参数名和上下文来源');
                  return;
                }
                onChange({ type: 'function', value: { ...draft, params } });
                setOpen(false);
              }}
            >
              确认函数
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};
