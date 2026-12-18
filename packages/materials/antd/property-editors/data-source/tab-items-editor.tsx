import { Flag, type StructuredEditorProps, type RecordValue } from '../collection/structured-field';
import { useLiveProperty } from '@/editor-controls/use-live-property';
import { validateAntdMaterialProps } from '../../validation';
import { Button, FieldLabel, Input } from '@origamix/ui';

export const TabItemsEditor = ({ value, onChange }: StructuredEditorProps) => {
  const {
    draft: items,
    change: setItems,
    error,
  } = useLiveProperty<RecordValue[]>(
    value,
    (value) => (Array.isArray(value) ? structuredClone(value) : []),
    (items) =>
      items.some(
        (item) =>
          typeof item.key !== 'string' ||
          !item.key ||
          typeof item.label !== 'string' ||
          !item.label.trim(),
      ) || validateAntdMaterialProps('tabs', { items }).length > 0
        ? '页签需要唯一标识和名称。'
        : undefined,
    onChange,
  );
  const update = (index: number, field: string, next: unknown) =>
    setItems(items.map((item, i) => (i === index ? { ...item, [field]: next } : item)));

  return (
    <div className='space-y-2'>
      {items.map((item, index) => (
        <fieldset key={index} className='space-y-2 rounded border border-border p-2'>
          <legend className='text-xs'>页签 {index + 1}</legend>
          {[
            ['key', '标识'],
            ['label', '名称'],
            ['children', '文本内容'],
          ].map(([field, label]) => (
            <FieldLabel key={field} className='block text-xs'>
              {label}
              <Input
                aria-label={`页签${index + 1}${label}`}
                value={String(item[field!] ?? '')}
                onChange={(event) => update(index, field!, event.target.value)}
              />
            </FieldLabel>
          ))}
          <Flag
            label='禁用页签'
            checked={Boolean(item.disabled)}
            change={(next) => update(index, 'disabled', next)}
          />
          <Flag
            label='允许关闭'
            checked={item.closable !== false}
            change={(next) => update(index, 'closable', next)}
          />
          <Button
            size='sm'
            variant='outline'
            onClick={() => setItems(items.filter((_, i) => i !== index))}
          >
            删除页签
          </Button>
          <Button
            size='sm'
            variant='outline'
            disabled={index === 0}
            onClick={() => {
              const next = [...items];
              [next[index - 1], next[index]] = [next[index]!, next[index - 1]!];
              setItems(next);
            }}
          >
            上移页签
          </Button>
        </fieldset>
      ))}
      <Button
        size='sm'
        variant='outline'
        onClick={() => setItems([...items, { key: '', label: '', children: '' }])}
      >
        添加页签
      </Button>
      {error && (
        <p role='alert' className='text-xs text-destructive'>
          {error}
        </p>
      )}
    </div>
  );
};
