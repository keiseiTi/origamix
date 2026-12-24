import type { PageFlow } from '@origamix/shared';

/** Order reachable nodes so an active join runs after its active predecessors. */
export const executionOrder = (flow: PageFlow): string[] => {
  const visited = new Set<string>();
  const active = new Set<string>();
  const ordered: string[] = [];
  const stack = [{ id: flow.startId, expanded: false }];
  while (stack.length) {
    const { id, expanded } = stack.pop()!;
    if (expanded) {
      active.delete(id);
      visited.add(id);
      ordered.push(id);
      continue;
    }
    if (visited.has(id)) continue;
    if (active.has(id)) throw new Error('流程包含循环连接');
    const node = flow.nodes[id];
    if (!node) throw new Error(`流程节点不存在：${id}`);
    active.add(id);
    stack.push({ id, expanded: true });
    for (const next of node.next) stack.push({ id: next, expanded: false });
  }
  return ordered.reverse();
};
