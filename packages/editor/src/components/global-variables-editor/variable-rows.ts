import type { GlobalVariable } from '@origamix/shared';
import { nanoid } from 'nanoid';
export interface VariableRow {
  id: string;
  variable: GlobalVariable;
  temporary: boolean;
}

export const emptyRow = (): VariableRow => ({
  id: nanoid(),
  temporary: true,
  variable: { name: '', description: '', type: 'string', defaultValue: '' },
});

const isEmptyTemporaryRow = ({ temporary, variable }: VariableRow): boolean =>
  temporary &&
  !variable.name.trim() &&
  !variable.description?.trim() &&
  variable.type === 'string' &&
  variable.defaultValue === '';

export const readVariables = (rows: VariableRow[]) => {
  const variables = rows.filter((row) => !isEmptyTemporaryRow(row)).map((row) => row.variable);
  if (variables.some((variable) => !variable.name.trim())) {
    throw new Error('请填写变量名称，未使用的行可通过删除按钮移除');
  }
  return variables;
};
