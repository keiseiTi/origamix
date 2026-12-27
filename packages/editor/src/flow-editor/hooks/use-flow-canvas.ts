import { useEffect, useRef, useState } from 'react';
import { equalJson, getElementLabel } from '@origamix/shared';
import { useToastManager } from '@origamix/ui';
import type LogicFlow from '@logicflow/core';
import { useFlowEditorSession } from '../flow-editor-context';
import { readGraph, type EventTarget } from '../flow-graph';
import { defaultNodeProps } from '../nodes/node-catalog';
import { createCommitQueue } from '../flow-commit-queue';
import { createFlowCanvas } from '../flow-canvas-instance';
import { bindFlowEvents } from '../flow-canvas-events';
import { commitFlowGraph } from '../flow-graph-sync';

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
    try {
      schemaRef.current = commitFlowGraph(lf, target, schema, onChange, lastGraph);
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
    const lf = createFlowCanvas(container.current, (id) =>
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
    lfRef.current = lf;
    lf.render(readGraph(schemaRef.current, target));
    lastGraph.current = structuredClone(lf.getGraphRawData());
    const { scheduleCommit, dispose } = createCommitQueue(commit);
    bindFlowEvents(lf, historyRef, setSelected, scheduleCommit);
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
    // Switching source replaces the request shape. LogicFlow otherwise merges obsolete bindings.
    if (selected.type === 'interfaceRequest' && Object.hasOwn(patch, 'apiId')) {
      for (const key of Object.keys(selected.properties ?? {})) {
        if (!['title', 'width', 'height'].includes(key)) lf.deleteProperty(selected.id, key);
      }
      if (!patch.apiId) patch = defaultNodeProps('interfaceRequest');
    }
    if (selected.type === 'interfaceRequest') {
      for (const key of Object.keys(patch)) {
        if (patch[key] === undefined) lf.deleteProperty(selected.id, key);
      }
      patch = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    }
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
