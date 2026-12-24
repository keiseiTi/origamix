import { useCollectionDraft, type CollectionEditorProps } from '../collection/use-collection-draft';
import { useRef } from 'react';
import { validateColumns } from '../../utils/structured-data-validation';

type Column = Record<string, unknown>;

const readColumns = (value: unknown): Column[] =>
  Array.isArray(value)
    ? value.map((column) =>
        column && typeof column === 'object' && !Array.isArray(column)
          ? { ...column }
          : { title: '', dataIndex: '' },
      )
    : [];

export const useColumnsDraft = ({ value, onChange }: CollectionEditorProps) => {
  const columns = readColumns(value);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const commit = (next: Column[], deletedIndex?: number) => {
    // The host remounts custom controls after a value commit; focus their replacement controls.
    const host = triggerRef.current?.parentElement?.parentElement;
    onChange?.(next);
    requestAnimationFrame(() => {
      const deletes = host?.querySelectorAll<HTMLButtonElement>('[data-column-delete]');
      const target =
        deletedIndex !== undefined && deletes?.length
          ? deletes[Math.min(deletedIndex, deletes.length - 1)]
          : host?.querySelector<HTMLButtonElement>('[data-columns-trigger]');
      target?.focus();
    });
  };
  const { open, onOpenChange, draft, error, change, move, add, remove, confirm, deleteItem } =
    useCollectionDraft(columns, validateColumns, commit);
  return {
    columns,
    triggerRef,
    open,
    onOpenChange,
    draft,
    error,
    change,
    move,
    add,
    remove,
    confirm,
    deleteItem,
  };
};
