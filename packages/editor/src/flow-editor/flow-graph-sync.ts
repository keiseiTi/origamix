import type LogicFlow from '@logicflow/core';
import { equalJson } from '@origamix/shared';
import { readGraph, withFlowGraph, type EventTarget } from './flow-graph';
import type { FlowEditorSession } from './flow-editor-context';

export const commitFlowGraph = (
  lf: LogicFlow,
  target: EventTarget,
  schema: FlowEditorSession['schema'],
  onChange: FlowEditorSession['onChange'],
  lastGraph: { current: LogicFlow.GraphData },
) => {
  const graph = lf.getGraphRawData();
  if (equalJson(graph, lastGraph.current)) return schema;
  const candidate = withFlowGraph(schema, target, graph);
  const accepted = onChange(candidate);
  // A plugin may transform the graph before the editor accepts it.
  if (accepted !== candidate && !equalJson(accepted, candidate))
    lf.render(readGraph(accepted, target));
  lastGraph.current = structuredClone(lf.getGraphRawData());
  return accepted;
};
