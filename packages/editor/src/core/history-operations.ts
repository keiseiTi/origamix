import { equalJson, type OrigamixPageSchema } from '@origamix/shared';

type HistoryOperation =
  | { path: readonly string[]; kind: 'set'; value: unknown }
  | { path: readonly string[]; kind: 'unset' };

export interface HistoryEntry {
  forward: HistoryOperation[];
  inverse: HistoryOperation[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export const deriveHistoryEntry = (
  before: OrigamixPageSchema,
  after: OrigamixPageSchema,
): HistoryEntry => {
  const forward: HistoryOperation[] = [];
  const inverse: HistoryOperation[] = [];

  const visit = (
    left: Record<string, unknown>,
    right: Record<string, unknown>,
    parent: string[],
  ) => {
    for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
      const path = [...parent, key];
      const hasLeft = Object.hasOwn(left, key);
      const hasRight = Object.hasOwn(right, key);
      const from = left[key];
      const to = right[key];
      if (hasLeft && hasRight) {
        if (from === to) continue;
        if (isRecord(from) && isRecord(to)) {
          visit(from, to, path);
          continue;
        }
        if (equalJson(from, to)) continue;
      }
      forward.push(
        hasRight ? { kind: 'set', path, value: structuredClone(to) } : { kind: 'unset', path },
      );
      inverse.push(
        hasLeft ? { kind: 'set', path, value: structuredClone(from) } : { kind: 'unset', path },
      );
    }
  };

  visit(before, after, []);
  return { forward, inverse };
};

// Repeated edits to the same fields can keep their original inverse operations.
export const mergeHistoryEntries = (
  previous: HistoryEntry,
  next: HistoryEntry,
): HistoryEntry | undefined => {
  if (
    previous.forward.length !== next.forward.length ||
    !previous.forward.every((operation, index) =>
      equalJson(operation.path, next.forward[index]?.path),
    )
  )
    return undefined;
  const merged: HistoryEntry = { forward: [], inverse: [] };
  for (const [index, forward] of next.forward.entries()) {
    const inverse = previous.inverse[index]!;
    if (forward.kind === 'unset' && inverse.kind === 'unset') continue;
    if (forward.kind === 'set' && inverse.kind === 'set' && equalJson(forward.value, inverse.value))
      continue;
    merged.forward.push(forward);
    merged.inverse.push(inverse);
  }
  return merged;
};

export const applyHistoryOperations = (
  schema: OrigamixPageSchema,
  operations: readonly HistoryOperation[],
): OrigamixPageSchema => {
  const draft = structuredClone(schema);
  for (const { path, ...operation } of operations) {
    const key = path.at(-1)!;
    let parent: Record<string, unknown> = draft;
    for (const segment of path.slice(0, -1)) {
      const child = Object.hasOwn(parent, segment) ? parent[segment] : undefined;
      if (!isRecord(child)) throw new Error('历史操作无法回放，原有草稿已保留');
      parent = child;
    }
    if (operation.kind === 'unset') delete parent[key];
    else
      Object.defineProperty(parent, key, {
        value: structuredClone(operation.value),
        enumerable: true,
        configurable: true,
        writable: true,
      });
  }
  return draft;
};
