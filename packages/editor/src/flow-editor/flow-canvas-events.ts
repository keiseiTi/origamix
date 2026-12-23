import type LogicFlow from '@logicflow/core';

type HistoryRef = { current: { undo: () => void; redo: () => void } };

const bindKeyboard = (lf: LogicFlow, historyRef: HistoryRef, clear: () => void) => {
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

export const bindFlowEvents = (
  lf: LogicFlow,
  historyRef: HistoryRef,
  setSelected: React.Dispatch<React.SetStateAction<LogicFlow.NodeData | null>>,
  scheduleCommit: () => void,
) => {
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
};
