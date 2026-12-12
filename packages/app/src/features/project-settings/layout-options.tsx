import { RadioGroup, RadioGroupItem } from '@origamix/ui';
import type { InitialLayoutVariant } from '@origamix/shared';

const layouts = [
  { value: 'side', label: '左右布局' },
  { value: 'top', label: '顶部布局' },
  { value: 'mix', label: '混合布局' },
] as const;

export const LayoutOptions = ({
  value,
  onChange,
}: {
  value: InitialLayoutVariant;
  onChange: (variant: InitialLayoutVariant) => void;
}) => (
  <RadioGroup
    aria-label='布局样式'
    value={value}
    onValueChange={(next) => {
      const option = layouts.find((layout) => layout.value === next);
      if (option) onChange(option.value);
    }}
    className='grid-cols-3'
  >
    {layouts.map((layout) => (
      <label
        key={layout.value}
        className='grid min-w-0 cursor-pointer gap-2 rounded-lg border border-border bg-card p-2 text-xs transition-colors hover:bg-accent/50 has-focus-visible:ring-2 has-focus-visible:ring-ring has-data-checked:border-primary/60 has-data-checked:bg-primary/5'
      >
        <span
          aria-hidden='true'
          className='flex aspect-[5/3] flex-col gap-1 rounded-md border border-border bg-background p-1.5'
        >
          {layout.value !== 'side' && <span className='h-2 rounded bg-primary/35' />}
          <span className='flex min-h-0 flex-1 gap-1'>
            {layout.value !== 'top' && <span className='w-1/4 rounded bg-primary/30' />}
            <span className='flex-1 rounded bg-muted' />
          </span>
        </span>
        <span className='flex items-center justify-between gap-1 font-medium'>
          {layout.label}
          <RadioGroupItem value={layout.value} className='size-3.5' />
        </span>
      </label>
    ))}
  </RadioGroup>
);
