import LogicFlow from '@logicflow/core';
import { SelectionSelect } from '@logicflow/extension';
import { nodeKinds } from './flow-graph';
import { createReactNode } from './flow-node-renderer';

export const createFlowCanvas = (container: HTMLElement, label: (id: string) => string) => {
  const lf = new LogicFlow({
    container,
    grid: { size: 20, type: 'dot', config: { color: '#a1a1aa', thickness: 1 } },
    background: { backgroundColor: 'transparent' },
    plugins: [SelectionSelect],
    keyboard: { enabled: true },
    guards: { beforeDelete: (data) => data.type !== 'start' },
    history: false,
    edgeTextEdit: false,
    nodeTextEdit: false,
    adjustEdge: false,
  });
  const reactNode = createReactNode(label);
  lf.register({ type: 'start', ...reactNode });
  nodeKinds.forEach((kind) => lf.register({ type: kind.type, ...reactNode }));
  lf.setTheme({
    polyline: { stroke: '#71717a', strokeWidth: 2 },
    anchor: { fill: '#ffffff', stroke: '#6366f1', r: 5 },
  });
  return lf;
};
