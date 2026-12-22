import type { OrigamixPageSchema } from '@origamix/shared';
import {
  applyHistoryOperations,
  deriveHistoryEntry,
  mergeHistoryEntries,
  type HistoryEntry,
} from '../core/history-operations';

export const historyPlugin = {
  id: 'editor.history',
  createSession: (limit: number) => {
    const undos: HistoryEntry[] = [];
    const redos: HistoryEntry[] = [];
    let lastGroup: string | undefined;
    let lastEdit = 0;

    const replay = (
      from: HistoryEntry[],
      to: HistoryEntry[],
      direction: keyof HistoryEntry,
      current: OrigamixPageSchema,
      validate: (draft: OrigamixPageSchema) => void,
    ) => {
      const entry = from.at(-1);
      if (!entry) return undefined;
      const draft = applyHistoryOperations(current, entry[direction]);
      validate(draft);
      from.pop();
      to.push(entry);
      lastGroup = undefined;
      return draft;
    };

    return {
      record: (previous: OrigamixPageSchema, next: OrigamixPageSchema, group?: string) => {
        const now = performance.now();
        const last =
          group && group === lastGroup && now - lastEdit <= 600 ? undos.at(-1) : undefined;
        let entry = deriveHistoryEntry(previous, next);
        if (last)
          entry =
            mergeHistoryEntries(last, entry) ??
            deriveHistoryEntry(applyHistoryOperations(previous, last.inverse), next);
        if (last) undos.pop();
        if (entry.forward.length) undos.push(entry);
        if (undos.length > limit) undos.shift();
        lastGroup = entry.forward.length ? group : undefined;
        lastEdit = now;
        redos.length = 0;
      },
      undo: (current: OrigamixPageSchema, validate: (draft: OrigamixPageSchema) => void) =>
        replay(undos, redos, 'inverse', current, validate),
      redo: (current: OrigamixPageSchema, validate: (draft: OrigamixPageSchema) => void) =>
        replay(redos, undos, 'forward', current, validate),
      status: () => ({ canUndo: undos.length > 0, canRedo: redos.length > 0 }),
    };
  },
};
