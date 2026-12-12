import { useId, useState } from 'react';
import { layoutIconNames, type LayoutIconName } from '@origamix/shared';
import { LayoutIcon } from '@origamix/materials/antd/layout';
import { Button, Field, FieldLabel, Input } from '@origamix/ui';

export const LayoutIconPicker = ({
  value,
  onChange,
}: {
  value?: LayoutIconName;
  onChange: (value: LayoutIconName | undefined) => void;
}) => {
  const id = useId();
  const [search, setSearch] = useState('');
  const matches = layoutIconNames.filter((name) =>
    name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <Field>
      <FieldLabel htmlFor={id}>菜单图标</FieldLabel>
      <div className='flex min-w-0 items-center gap-2 text-sm'>
        <LayoutIcon name={value} />
        <span className='min-w-0 flex-1 truncate'>{value ?? '无图标'}</span>
        <Button
          type='button'
          size='sm'
          variant='ghost'
          disabled={!value}
          onClick={() => onChange(undefined)}
        >
          清除
        </Button>
      </div>
      <Input
        id={id}
        value={search}
        placeholder='搜索图标英文名称，如 Home'
        onChange={(event) => setSearch(event.target.value)}
      />
      <div
        className='grid max-h-40 grid-cols-5 gap-1 overflow-auto rounded-md border border-border p-2'
        role='group'
        aria-label='可选菜单图标'
      >
        {matches.map((name) => (
          <Button
            key={name}
            type='button'
            size='icon-sm'
            variant={value === name ? 'secondary' : 'ghost'}
            aria-label={name}
            title={name}
            aria-pressed={value === name}
            onClick={() => onChange(name)}
          >
            <LayoutIcon name={name} />
          </Button>
        ))}
        {!matches.length && (
          <p className='col-span-5 text-sm text-muted-foreground'>没有匹配的图标</p>
        )}
      </div>
    </Field>
  );
};
