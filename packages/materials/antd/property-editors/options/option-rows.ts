import { validateAntdMaterialProps } from '../../validation';

export type Row = Record<string, unknown>;

export const readOptions = (value: unknown): Row[] =>
  Array.isArray(value)
    ? value.map((item) =>
        typeof item === 'object' && item !== null
          ? { ...item }
          : { label: String(item), value: item },
      )
    : [];

export const validateOptions = (rows: Row[]): string | undefined => {
  for (const row of rows) {
    if (
      typeof row.label !== 'string' ||
      !row.label.trim() ||
      !['string', 'number', 'boolean'].includes(typeof row.value) ||
      row.value === '' ||
      (typeof row.value === 'number' && !Number.isFinite(row.value))
    )
      return '请填写选项名称和有效的值。';
  }
  return validateAntdMaterialProps('select', { options: rows })[0]?.message;
};
