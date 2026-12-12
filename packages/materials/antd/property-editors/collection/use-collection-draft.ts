import { nanoid } from 'nanoid';
import { useState } from 'react';

type Item = Record<string, unknown>;
type DraftRow = { id: string; item: Item };
export interface CollectionEditorProps {
  value?: unknown;
  onChange?: (value: unknown) => void;
}

/** Keep stable row IDs in the dialog only. Validation and commits use plain values. */
export const useCollectionDraft = (
  items: Item[],
  validate: (next: Item[]) => string | undefined,
  onCommit: (next: Item[], deletedIndex?: number) => void,
) => {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DraftRow[]>([]);
  const [error, setError] = useState<string>();
  const onOpenChange = (next: boolean) => {
    if (next) setDraft(items.map((item) => ({ id: nanoid(), item })));
    setError(undefined);
    setOpen(next);
  };
  const change = (id: string, field: string, value: unknown) => {
    setDraft((rows) =>
      rows.map((row) => {
        if (row.id !== id) return row;
        const item = { ...row.item, [field]: value };
        if (value === undefined) delete item[field];
        return { ...row, item };
      }),
    );
    setError(undefined);
  };
  const add = (item: Item) => {
    const id = nanoid();
    setDraft((rows) => [...rows, { id, item }]);
    setError(undefined);
  };
  const remove = (id: string) => {
    setDraft((rows) => rows.filter((row) => row.id !== id));
    setError(undefined);
  };
  const move = (index: number, offset: number) =>
    setDraft((rows) => {
      const target = index + offset;
      if (target < 0 || target >= rows.length) return rows;
      const next = [...rows];
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });
  const commit = (next: Item[], deletedIndex?: number) => {
    const issue = validate(next);
    setError(issue);
    if (issue) return;
    setOpen(false);
    onCommit(next, deletedIndex);
  };
  const confirm = () => commit(draft.map((row) => row.item));
  const deleteItem = (index: number) =>
    commit(
      items.filter((_, i) => i !== index),
      index,
    );
  return { open, onOpenChange, draft, error, change, move, add, remove, confirm, deleteItem };
};
