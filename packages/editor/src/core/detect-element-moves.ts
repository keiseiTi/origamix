// A sibling insertion/deletion shifts indices without moving surviving nodes.
export const reorderedIds = (before: string[], after: string[]): Set<string> => {
  // IDs are unique, so the common subsequence is an LIS of previous indices.
  const positions = new Map(before.map((id, index) => [id, index]));
  const tails: number[] = [],
    previous: number[] = [];
  for (let index = 0; index < after.length; index++) {
    const value = positions.get(after[index]!)!;
    let left = 0,
      right = tails.length;
    while (left < right) {
      const middle = (left + right) >>> 1;
      if (positions.get(after[tails[middle]!]!)! < value) left = middle + 1;
      else right = middle;
    }
    previous[index] = left ? tails[left - 1]! : -1;
    tails[left] = index;
  }
  const retained = new Set<string>();
  for (let index = tails.at(-1) ?? -1; index >= 0; index = previous[index]!)
    retained.add(after[index]!);
  return new Set(after.filter((id) => !retained.has(id)));
};
