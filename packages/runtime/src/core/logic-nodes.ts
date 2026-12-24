import { interfaceRequest } from './request-node';
import { bindProperty } from './property-binding';
import { navigateEnginePage } from './page-navigation';
import {
  assertRuntimeField,
  assertRuntimeMethod,
  commitMaterialProps,
  runtimeCapability,
} from './material-state';
import type { FlowExecuteContext, LogicNodes } from './types';
import { isFlowNodeProps, type FlowNodeProps, type RuntimeFlowNodeType } from '@origamix/shared';

import { executeHyperValue, resolveHyperContext } from './execute';

type Context = FlowExecuteContext<Record<string, unknown>>;
type NodeContext<T extends RuntimeFlowNodeType> = Omit<Context, 'data'> & {
  data: FlowNodeProps<T>;
};
type NodeHandlers = {
  [T in RuntimeFlowNodeType]: (context: NodeContext<T>) => unknown;
};

const safeKey = (value: string): boolean =>
  !['__proto__', 'prototype', 'constructor'].includes(value);

const elementId = (context: Context, value: unknown): string | undefined =>
  typeof value === 'string' && safeKey(value) && Object.hasOwn(context.engine.elements, value)
    ? value
    : undefined;

const portal =
  (open: boolean) =>
  (context: NodeContext<'openModalDrawer' | 'closeModalDrawer'>): void => {
    const id = elementId(context, context.data.elementId);
    if (id && runtimeCapability(context.engine, id)?.role === 'overlay')
      commitMaterialProps(context.engine, { [id]: { open } });
  };

/** Declarative actions shared by preview and generated projects. */
const handlers: NodeHandlers = {
  setElementProps: async (context) => {
    const { engine, data } = context;
    const changes: Record<string, Record<string, unknown>> = {};
    for (const setter of data.setters) {
      const id = elementId(context, setter.elementId);
      if (
        id &&
        typeof setter.propName === 'string' &&
        setter.propName &&
        safeKey(setter.propName)
      ) {
        assertRuntimeField(engine, id, setter.propName, true);
        changes[id] = {
          ...changes[id],
          [setter.propName]: await executeHyperValue(context, setter.value),
        };
      }
    }
    if (context.signal?.aborted || engine.disposed) return;
    for (const { elementId: id, propName, value, follow } of data.setters) {
      if (!Object.hasOwn(changes, id) || !Object.hasOwn(changes[id]!, propName)) continue;
      const reference =
        follow && value.type === 'contextValue' && value.value.startsWith('app.')
          ? value.value
          : undefined;
      if (reference) changes[id]![propName] = resolveHyperContext({ engine, data: {} }, reference);
      bindProperty(engine, id, propName, reference);
    }
    commitMaterialProps(engine, changes);
  },
  visibleElement: async (context) => {
    const { engine, data } = context;
    const ids = data.elementIds
      .map((id) => elementId(context, id))
      .filter((id): id is string => Boolean(id));
    const visible = await executeHyperValue(context, data.value);
    if (context.signal?.aborted || engine.disposed) return;
    if (visible === false) engine.hiddenElements(ids);
    else engine.showElements(ids);
  },
  setGlobalVariable: async (context) => {
    const entries = context.data.setters;
    const changes: [string, unknown][] = [];
    const appChanges: [string, unknown][] = [];
    for (const setter of entries)
      if (typeof setter.name === 'string' && setter.name && safeKey(setter.name))
        (setter.scope === 'app' ? appChanges : changes).push([
          setter.name,
          await executeHyperValue(context, setter.value),
        ]);
    if (context.signal?.aborted || context.engine.disposed) return;
    if (appChanges.length) {
      if (!context.engine.app) throw new Error('缺少应用上下文');
      context.engine.app.store.setMany(Object.fromEntries(appChanges));
    }
    for (const [name, value] of changes) context.engine.setGlobalVariable(name, value);
  },
  emitElementAction: async (context) => {
    const results: Promise<PromiseSettledResult<unknown>>[] = [];
    for (const setter of context.data.setters) {
      const id = elementId(context, setter.elementId);
      if (!id || typeof setter.methodName !== 'string' || !safeKey(setter.methodName)) continue;
      assertRuntimeMethod(context.engine, id, setter.methodName);
      const values = context.engine.getContextValue(id);
      if (!values || !Object.hasOwn(values, setter.methodName)) continue;
      const method = values[setter.methodName];
      if (typeof method !== 'function') continue;
      const value = await executeHyperValue(context, setter.value);
      if (context.signal?.aborted || context.engine.disposed) return;
      results.push(
        Promise.resolve()
          .then(() => method(value))
          .then(
            (value) => ({ status: 'fulfilled', value }),
            (reason: unknown) => ({ status: 'rejected', reason }),
          ),
      );
    }
    const settled = await Promise.all(results);
    const failed = settled.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
    return settled;
  },
  openModalDrawer: portal(true),
  closeModalDrawer: portal(false),
  condition: async (context) => Boolean(await executeHyperValue(context, context.data.judgment)),
  interfaceRequest,
  navigatePage: (context) => {
    if (!context.signal?.aborted && !context.engine.disposed)
      navigateEnginePage(context.engine, context.data.pageId);
  },
  customJS: (context) => executeHyperValue(context, context.data.value, true),
};

// The Engine accepts untyped data. Validate it before entering a typed handler.
const registerNode =
  <T extends RuntimeFlowNodeType>(type: T) =>
  (context: Context): unknown => {
    const data = context.data;
    if (!isFlowNodeProps(type, data)) throw new Error(`Invalid flow node properties: ${type}`);
    return handlers[type]({ ...context, data });
  };

export const logicNodes: LogicNodes = Object.fromEntries(
  (Object.keys(handlers) as RuntimeFlowNodeType[]).map((type) => [type, registerNode(type)]),
);

/** Direct evaluators may report errors; the production dispatcher consumes rejections. */
export const createLogicNodes = (onError?: (error: unknown) => void): LogicNodes => {
  if (!onError) return logicNodes;
  const stopped = new WeakSet<object>();
  return Object.fromEntries(
    Object.entries(logicNodes).map(([type, handler]) => [
      type,
      async (context: Context) => {
        const run = context.lastReturnedVal;
        if (run && stopped.has(run)) return;
        try {
          return await handler(context);
        } catch (error) {
          if (run) stopped.add(run);
          onError(error);
          return undefined;
        }
      },
    ]),
  );
};
