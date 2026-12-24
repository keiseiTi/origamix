import type { PageFlow } from '@origamix/shared';
import type { RuntimeObserver } from './observation';
import type { LogicNodes, RuntimeEngine, RuntimeSchema } from './types';
import { executionOrder } from './execution-order';

const observeExecution = (
  observer: RuntimeObserver | undefined,
  binding: RuntimeSchema['bindElements'][number],
  signal: AbortSignal,
) => {
  const executionId = observer?.nextExecution();
  const started = executionId === undefined ? 0 : performance.now();
  const observeFlow = (status: 'started' | 'completed' | 'failed' | 'cancelled') => {
    if (executionId !== undefined)
      observer?.emit({
        kind: 'flow',
        executionId,
        flowId: binding.flowId,
        elementId: binding.id,
        status,
        durationMs: status === 'started' ? 0 : performance.now() - started,
      });
  };
  let finished = false;
  const finish = (status: 'completed' | 'failed' | 'cancelled') => {
    if (finished) return;
    finished = true;
    signal.removeEventListener('abort', cancel);
    observeFlow(status);
  };
  const cancel = () => finish('cancelled');
  if (executionId !== undefined) signal.addEventListener('abort', cancel, { once: true });
  observeFlow('started');
  return { executionId, finish };
};

export const withFlowEngine = ({
  engine,
  schema,
  logicNodes,
  onError,
  observer,
}: {
  engine: RuntimeEngine;
  schema: RuntimeSchema;
  logicNodes: LogicNodes;
  observer?: RuntimeObserver;
  onError?: (error: unknown) => void;
}): void => {
  for (const binding of schema.bindElements) {
    const flow = schema.flows[binding.flowId];
    if (!flow) throw new Error(`流程不存在：${binding.flowId}`);

    const order = executionOrder(flow);
    engine.injectCallback(binding.id, binding.event, (payload) => {
      if (engine.disposed) return;
      // Capture once per invocation, before any observer or async node can start another flow.
      const event = { payload: structuredClone(payload ?? null) };
      const signal = engine.signal;
      const { executionId, finish } = observeExecution(observer, binding, signal);
      const values: Record<string, unknown> = {};
      const promise = executeFlow(flow, order, {
        engine,
        logicNodes,
        observer,
        executionId,
        signal,
        event,
        values,
      });
      // Consume rejections even when a material deliberately ignores the event return value.
      void promise
        .then(
          () => finish(signal.aborted ? 'cancelled' : 'completed'),
          (error: unknown) => {
            finish(signal.aborted ? 'cancelled' : 'failed');
            if (!signal.aborted) onError?.(error);
          },
        )
        .catch(() => {
          // The original promise still delivers the original failure to its caller.
        });

      return promise;
    });
  }
};

interface Execution {
  engine: RuntimeEngine;
  logicNodes: LogicNodes;
  observer?: RuntimeObserver;
  executionId?: number;
  signal: AbortSignal;
  event: { payload: unknown };
  values: Record<string, unknown>;
}

const executeFlow = async (flow: PageFlow, order: string[], execution: Execution) => {
  const activeNodes = new Set([flow.startId]);
  for (const id of order) {
    if (execution.signal.aborted || execution.engine.disposed) return;
    if (!activeNodes.has(id)) continue;
    await executeNode(flow, id, execution, activeNodes);
  }
};

const executeNode = async (
  flow: PageFlow,
  id: string,
  { engine, logicNodes, observer, executionId, signal, event, values }: Execution,
  activeNodes: Set<string>,
) => {
  if (signal.aborted || engine.disposed) return;
  const node = flow.nodes[id];

  const nodeStarted = executionId === undefined ? 0 : performance.now();
  let result: unknown;
  try {
    if (!node) throw new Error(`流程节点不存在：${id}`);
    const handler = logicNodes[node.type];
    if (!handler) throw new Error(`未知流程节点：${node.type}`);
    result = await handler({
      data: node.props,
      engine,
      event,
      lastReturnedVal: values,
      signal,
      observeRequest:
        executionId === undefined
          ? undefined
          : (record) => {
              observer?.emit({ ...record, kind: 'request', executionId, nodeId: id });
            },
    });
  } catch (error) {
    if (executionId !== undefined && !signal.aborted)
      observer?.emit({
        kind: 'node',
        executionId,
        nodeId: id,
        status: 'failed',
        code: 'NODE_EXECUTION_ERROR',
        durationMs: performance.now() - nodeStarted,
      });
    throw error;
  }
  if (executionId !== undefined && !signal.aborted)
    observer?.emit({
      kind: 'node',
      executionId,
      nodeId: id,
      status: 'completed',
      durationMs: performance.now() - nodeStarted,
    });
  if (signal.aborted || engine.disposed) return;
  values[id] = result;
  const next =
    node.type === 'condition'
      ? node.next.filter((nextId) =>
          (node.props.condition as { value: boolean; nextNode: string }[] | undefined)?.some(
            (branch) => branch.value === result && branch.nextNode === nextId,
          ),
        )
      : node.next;
  for (const nextId of next) activeNodes.add(nextId);
};
