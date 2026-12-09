import type { AttributeConfig } from '@/material';

export const gridColumnCounts = ['auto', '2', '3', '4', '6'] as const;

export const gridColumnsConfig = {
  field: 'gridColumns',
  label: '栅格列数',
  uiType: 'select',
  props: {
    options: gridColumnCounts.map((value) => ({
      label: value === 'auto' ? '随可用宽度调整' : `${value} 列`,
      value,
    })),
  },
} satisfies AttributeConfig;
