import { Flag, type StructuredEditorProps, type RecordValue } from '../collection/structured-field';
import { useState } from 'react';
import { FieldLabel, Input } from '@origamix/ui';
import { Choice } from '@/editor-controls/choice';

const isRecord = (value: unknown): value is RecordValue =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export const PaginationEditor = ({ value, onChange }: StructuredEditorProps) => {
  const [pending, setPending] = useState<{
    base: unknown;
    draft: RecordValue | false;
    error: string;
  }>();
  const draft = pending && pending.base === value ? pending.draft : isRecord(value) ? value : false;
  const error = pending && pending.base === value ? pending.error : '';
  const commit = (next: RecordValue | false) => {
    const issue =
      next !== false &&
      (['pageSize', 'current'] as const).some((field) => {
        const number = next[field] ?? (field === 'pageSize' ? 10 : 1);
        return !Number.isInteger(number) || Number(number) < 1;
      })
        ? '页码和每页条数必须是正整数。'
        : '';
    setPending({ base: value, draft: next, error: issue });
    if (!issue) onChange?.(next);
  };
  const patch = (field: string, next: unknown) => commit({ ...draft, [field]: next });
  return (
    <div className='space-y-3'>
      <Flag
        label='开启分页'
        checked={draft !== false}
        change={(enabled) =>
          commit(enabled ? { current: 1, pageSize: 10, position: ['bottomRight'] } : false)
        }
      />
      {draft !== false && (
        <>
          {(['pageSize', 'current'] as const).map((field) => (
            <FieldLabel key={field} className='block text-xs'>
              {field === 'pageSize' ? '每页条数' : '初始页码'}
              <Input
                aria-label={field === 'pageSize' ? '每页条数' : '初始页码'}
                type='number'
                min={1}
                step={1}
                value={String(draft[field] ?? (field === 'pageSize' ? 10 : 1))}
                onChange={(event) =>
                  patch(field, event.target.value === '' ? '' : Number(event.target.value))
                }
              />
            </FieldLabel>
          ))}
          <Choice
            label='分页位置'
            value={String((draft.position as string[])?.[0] ?? 'bottomRight')}
            options={[
              'topLeft',
              'topCenter',
              'topRight',
              'bottomLeft',
              'bottomCenter',
              'bottomRight',
              'none',
            ].map((value, index) => ({
              value,
              label: ['上左', '上中', '上右', '下左', '下中', '下右', '隐藏'][index]!,
            }))}
            onChange={(next) => patch('position', [next])}
          />
          <Flag
            label='单页隐藏'
            checked={Boolean(draft.hideOnSinglePage)}
            change={(next) => patch('hideOnSinglePage', next)}
          />
          <Flag
            label='简洁分页'
            checked={Boolean(draft.simple)}
            change={(next) => patch('simple', next)}
          />
          {!draft.simple && (
            <>
              <Flag
                label='快速跳页'
                checked={Boolean(draft.showQuickJumper)}
                change={(next) => patch('showQuickJumper', next)}
              />
              <Flag
                label='切换每页条数'
                checked={Boolean(draft.showSizeChanger)}
                change={(next) => patch('showSizeChanger', next)}
              />
            </>
          )}
        </>
      )}
      {error && (
        <p role='alert' className='text-xs text-destructive'>
          {error}
        </p>
      )}
    </div>
  );
};
