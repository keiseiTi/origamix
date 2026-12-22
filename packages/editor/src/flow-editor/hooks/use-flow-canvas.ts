import { useEffect, useRef, useState } from 'react';

import { equalJson, getElementLabel } from '@origamix/shared';
import { useToastManager } from '@origamix/ui';
import LogicFlow from '@logicflow/core';
import { SelectionSelect } from '@logicflow/extension';
import { useFlowEditorSession } from '../flow-editor-context';

import { nodeKinds, readGraph, withFlowGraph, type EventTarget } from '../flow-graph';
import { createReactNode } from '../flow-node-renderer';
import { defaultNodeProps } from '../nodes/node-catalog';

const createCommitQueue = (commit: () => void) => {
  // LogicFlow may emit several events inside one model mutation (e.g. deleting
  // a node also deletes edges). Read the completed graph after that mutation.
  let scheduled = false;
  let active = true;
  const scheduleCommit = (): void => {
    if (!active || scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      if (!active) return;
      scheduled = false;
      commit();
    });
  };

  return {
    scheduleCommit,
    dispose: () => {
      active = false;
      if (scheduled) commit();
    },
  };
};

const bindKeyboard = (
  lf: LogicFlow,
  historyRef: { current: { undo: () => void; redo: () => void } },
  clear: () => void,
) => {
  const shortcut = (keys: string[], action: () => void) =>
    lf.keyboard.on(keys, () => {
      action();
      clear();
      lf.container.focus();
      return false;
    });
  lf.keyboard.off(['cmd+c', 'ctrl+c', 'cmd+v', 'ctrl+v']);
  shortcut(['delete', 'backspace'], () => {
    const elements = lf.getSelectElements(true);
    elements.edges.forEach((edge) => lf.deleteEdge(edge.id));
    elements.nodes.forEach((node) => lf.deleteNode(node.id));
  });
  shortcut(['cmd+z', 'ctrl+z'], () => historyRef.current.undo());
  shortcut(['cmd+y', 'ctrl+y', 'cmd+shift+z', 'ctrl+shift+z'], () => historyRef.current.redo());
};

export const useFlowCanvas = (target: EventTarget | null) => {
  const { schema, materials, onChange, history, application } = useFlowEditorSession();
  const container = useRef<HTMLDivElement>(null);
  const lfRef = useRef<LogicFlow | null>(null);
  const lastGraph = useRef<LogicFlow.GraphData>({ nodes: [], edges: [] });
  const [selected, setSelected] = useState<LogicFlow.NodeData | null>(null);
  const [selectionTarget, setSelectionTarget] = useState(target);
  if (selectionTarget !== target) {
    setSelectionTarget(target);
    setSelected(null);
  }
  const historyRef = useRef(history);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  const notifications = useToastManager();
  const schemaRef = useRef(schema);

  useEffect(() => {
    schemaRef.current = schema;
  }, [schema]);

  const commit = (): void => {
    const schema = schemaRef.current;
    const lf = lfRef.current;
    if (!lf || !target) return;
    const graph = lf.getGraphRawData();
    if (equalJson(graph, lastGraph.current)) return;
    try {
      const candidate = withFlowGraph(schema, target, graph);
      const accepted = onChange(candidate);
      schemaRef.current = accepted;
      if (accepted !== candidate && !equalJson(accepted, candidate))
        lf.render(readGraph(accepted, target));
      lastGraph.current = structuredClone(lf.getGraphRawData());
    } catch (reason) {
      lf.render(structuredClone(lastGraph.current));
      setSelected((current) => (current ? (lf.getNodeDataById(current.id) ?? null) : null));
      notifications.add({
        id: 'editor-flow-error',
        type: 'error',
        priority: 'high',
        title: reason instanceof Error ? reason.message : '流程更新失败',
        description: '已保留上一次有效流程。',
      });
    }
  };

  useEffect(() => {
    if (!container.current || !target) return;
    const lf = new LogicFlow({
      container: container.current,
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
    lfRef.current = lf;
    const reactNode = createReactNode((id) =>
      getElementLabel(
        id,
        schemaRef.current.elements[id],
        String(
          materials.find((material) => material.type === schemaRef.current.elements[id]?.type)
            ?.title ??
            schemaRef.current.elements[id]?.type ??
            id,
        ),
      ),
    );
    lf.register({ type: 'start', ...reactNode });
    nodeKinds.forEach((kind) => lf.register({ type: kind.type, ...reactNode }));
    lf.setTheme({
      polyline: { stroke: '#71717a', strokeWidth: 2 },
      anchor: { fill: '#ffffff', stroke: '#6366f1', r: 5 },
    });
    lf.render(readGraph(schemaRef.current, target));
    lastGraph.current = structuredClone(lf.getGraphRawData());
    const { scheduleCommit, dispose } = createCommitQueue(commit);
    bindKeyboard(lf, historyRef, () => setSelected(null));
    const selectAddedNode = ({ data }: { data: LogicFlow.NodeData }): void => {
      lf.selectElementById(data.id);
      setSelected(data);
      lf.container.focus();
    };
    lf.on('node:add,node:dnd-add', selectAddedNode);
    lf.on('node:delete', ({ data }) =>
      setSelected((current) => (current?.id === data.id ? null : current)),
    );
    lf.on('node:click', ({ data }) => setSelected(data));
    lf.on('blank:click', () => setSelected(null));
    lf.on(
      'node:add,node:dnd-add,node:delete,node:drop,node:properties-change,edge:add,edge:delete,edge:adjust,edge:exchange-node',
      scheduleCommit,
    );
    lf.setDefaultEdgeType('polyline');
    const observer = new ResizeObserver(() => lf.resize());
    observer.observe(container.current);
    return () => {
      dispose();
      observer.disconnect();
      lfRef.current = null;
      lf.destroy();
    };
    // Replace only the LogicFlow instance on event changes; reconcile schema changes below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  useEffect(() => {
    const lf = lfRef.current;
    if (!lf || !target) return;
    const graph = readGraph(schema, target);
    if (equalJson(graph, lastGraph.current)) return;
    lf.render(graph);
    lastGraph.current = structuredClone(lf.getGraphRawData());
    setSelected((current) => (current ? (lf.getNodeDataById(current.id) ?? null) : null));
  }, [schema, target]);

  const update = (patch: Record<string, unknown>): void => {
    if (!selected) return;
    const lf = lfRef.current!;
    lf.setProperties(selected.id, patch);
    setSelected(lf.getNodeDataById(selected.id) ?? null);
  };

  const addWithKeyboard = (type: string): void => {
    const lf = lfRef.current;
    if (!lf || !container.current) return;
    const bounds = container.current.getBoundingClientRect();
    const { canvasOverlayPosition } = lf.getPointByClient(
      bounds.left + bounds.width / 2,
      bounds.top + bounds.height / 2,
    );
    lf.addNode({ type, ...canvasOverlayPosition, properties: defaultNodeProps(type, application) });
  };

  return {
    schema,
    materials,
    history,
    container,
    lfRef,
    selected,
    setSelected,
    update,
    addWithKeyboard,
  };
};
