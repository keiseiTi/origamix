import { Input, RadioGroup, RadioGroupItem } from '@origamix/ui';
import { useState, type ComponentProps } from 'react';
import type { CustomAttributeConfig, PanelConfig } from '@/material';
import { isSpacingEdges, spacingSides } from '../utils/spacing';

const labels = { top: '上', right: '右', bottom: '下', left: '左' };

const SpacingInput = ({
  label,
  value,
  minimum,
  mixed,
  onCommit,
}: {
  label: string;
  value?: number;
  minimum?: number;
  mixed?: boolean;
  onCommit: (value: number) => void;
}) => {
  const [draft, setDraft] = useState<string>();
  return (
    <label className='grid min-w-0 gap-1 text-xs'>
      <span>{label}</span>
      <Input
        type='number'
        step='any'
        min={minimum}
        value={draft ?? value ?? ''}
        placeholder={mixed ? '混合值' : '0'}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={() => {
          const next = draft?.trim() ? Number(draft) : undefined;
          setDraft(undefined);
          if (
            next !== undefined &&
            Number.isFinite(next) &&
            (minimum === undefined || next >= minimum)
          )
            onCommit(next);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
      />
    </label>
  );
};

type ControlProps = ComponentProps<CustomAttributeConfig['render']>;

const SpacingControl = ({
  value,
  onChange,
  label,
  minimum,
}: ControlProps & { label: string; minimum?: number }) => {
  const amount = typeof value === 'number' ? value : 0;
  const edges = isSpacingEdges(value)
    ? value
    : { top: amount, right: amount, bottom: amount, left: amount };
  const uniform = spacingSides.every((side) => edges[side] === edges.top);
  const [mode, setMode] = useState<'all' | 'edges'>();
  const activeMode = mode ?? (uniform ? 'all' : 'edges');

  return (
    <fieldset className='grid min-w-0 gap-2'>
      <legend className='text-xs mb-2'>{label}（px）</legend>
      <RadioGroup
        aria-label={`${label}编辑方式`}
        value={activeMode}
        onValueChange={(next) => {
          if (next === 'all' || next === 'edges') setMode(next);
        }}
        className='flex gap-4'
      >
        <label className='flex cursor-pointer items-center gap-2 text-sm'>
          <RadioGroupItem value='all' />
          全部
        </label>
        <label className='flex cursor-pointer items-center gap-2 text-sm'>
          <RadioGroupItem value='edges' />
          四边
        </label>
      </RadioGroup>
      {activeMode === 'all' ? (
        <SpacingInput
          label='全部'
          value={uniform && value !== undefined ? edges.top : undefined}
          minimum={minimum}
          mixed={!uniform}
          onCommit={(next) => onChange?.(next)}
        />
      ) : (
        <div className='grid grid-cols-2 gap-2'>
          {spacingSides.map((side) => (
            <SpacingInput
              key={side}
              label={labels[side]}
              value={edges[side]}
              minimum={minimum}
              onCommit={(next) => {
                const updated = { ...edges, [side]: next };
                onChange?.(spacingSides.every((edge) => updated[edge] === next) ? next : updated);
              }}
            />
          ))}
        </div>
      )}
    </fieldset>
  );
};

const PaddingControl = (props: ControlProps) => (
  <SpacingControl {...props} label='内边距' minimum={0} />
);
const MarginControl = (props: ControlProps) => <SpacingControl {...props} label='外边距' />;

const spacingSchema = (minimum?: number) => {
  const number = { type: 'number', ...(minimum === undefined ? {} : { minimum }) };
  return {
    anyOf: [
      number,
      {
        type: 'object',
        properties: Object.fromEntries(spacingSides.map((side) => [side, number])),
        required: [...spacingSides],
        additionalProperties: false,
      },
    ],
  };
};

export const spacingStylePanel: PanelConfig = {
  title: '样式',
  configs: [
    {
      field: 'padding',
      label: '',
      uiType: 'custom',
      resetOnValueChange: false,
      schema: spacingSchema(0),
      render: PaddingControl,
    },
    {
      field: 'margin',
      label: '',
      uiType: 'custom',
      resetOnValueChange: false,
      schema: spacingSchema(),
      render: MarginControl,
    },
  ],
};
