import { useEditorStore, useEditorStoreApi } from '../../session/editor-context';
import { useEditorContext } from '../../hooks/use-editor-context';
import { useEditorSelector } from '../../hooks/use-editor-selector';
import type { GlobalVariable } from '@origamix/shared';
import { nanoid } from 'nanoid';
import { useState } from 'react';
import { emptyRow, readVariables, type VariableRow } from './variable-rows';

export const useVariableDraft = (onDone: () => void) => {
  const schema = useEditorStore((state) => state.schema);
  const store = useEditorStoreApi();
  const editor = useEditorContext();
  const readOnly = useEditorSelector((state) => state.readOnly);
  const [rows, setRows] = useState<VariableRow[]>(() =>
    schema.context?.globalVariables?.length
      ? schema.context.globalVariables.map((variable) => ({
          id: nanoid(),
          variable: { ...variable },
          temporary: false,
        }))
      : [emptyRow()],
  );
  const [error, setError] = useState<string | null>(null);

  const update = (id: string, patch: Partial<GlobalVariable>): void => {
    setRows((current) =>
      current.map((row) =>
        row.id === id ? { ...row, variable: { ...row.variable, ...patch } } : row,
      ),
    );
    setError(null);
  };

  const insert = (id: string): void => {
    setRows((current) => {
      const index = current.findIndex((row) => row.id === id);
      return [...current.slice(0, index + 1), emptyRow(), ...current.slice(index + 1)];
    });
    setError(null);
  };

  const remove = (id: string): void => {
    setRows((current) => {
      const remaining = current.filter((row) => row.id !== id);
      return remaining.length ? remaining : [emptyRow()];
    });
    setError(null);
  };

  const save = (): void => {
    try {
      const variables = readVariables(rows);
      const schema = store.getState().schema;
      editor.setSchema({ ...schema, context: { ...schema.context, globalVariables: variables } });
      setError(null);
      onDone();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存失败，请重试');
    }
  };

  const updateJson = (id: string, value: string) => {
    try {
      update(id, { defaultValue: JSON.parse(value) });
    } catch {
      setError('对象或数组默认值必须为有效 JSON');
    }
  };
  return { rows, error, updateJson, readOnly, update, insert, remove, save };
};
