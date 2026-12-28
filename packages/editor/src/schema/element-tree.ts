import type { OrigamixPageSchema as Schema } from '@origamix/shared';
// Published layout structures are immutable. Draft operations replace the structure before editing children.
type Position = { parentId: string; index: number };
const layouts = new WeakMap<Schema['layout']['structure'], Map<string, Position>>();

export const elementPositions = (schema: Schema): ReadonlyMap<string, Position> => {
  const { structure } = schema.layout;
  const cached = layouts.get(structure);
  if (cached) return cached;
  const positions = new Map<string, Position>();
  for (const [parentId, children] of Object.entries(structure)) {
    children.forEach((id, index) => positions.set(id, { parentId, index }));
  }
  layouts.set(structure, positions);
  return positions;
};

export const getParents = (schema: Schema, id: string): string[] => {
  const parents: string[] = [];
  const visited = new Set([id]);
  const positions = elementPositions(schema);
  let current = id;
  while (current !== schema.layout.root) {
    const parent = positions.get(current)?.parentId;
    if (!parent) break;
    if (visited.has(parent)) throw new Error('页面布局包含循环');
    parents.push(parent);
    visited.add(parent);
    current = parent;
  }
  return parents;
};

const depths = new WeakMap<Schema, Map<string, number>>();
export const getDepth = (schema: Schema, id: string): number => {
  let cache = depths.get(schema);
  if (!cache) {
    cache = new Map([[schema.layout.root, 0]]);
    depths.set(schema, cache);
  }
  const positions = elementPositions(schema);
  const path = new Set<string>();
  let current = id;
  while (!cache.has(current)) {
    const parent = positions.get(current)?.parentId;
    if (!parent) break;
    if (path.has(current)) throw new Error('页面布局包含循环');
    path.add(current);
    current = parent;
  }
  const depth = (cache.get(current) ?? 0) + path.size;
  let level = depth;
  for (const key of path) cache.set(key, level--);
  return depth;
};
