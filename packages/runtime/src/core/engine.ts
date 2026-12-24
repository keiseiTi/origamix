import { materialSession } from './material-session';
import { parseLayout } from './layout';
import type { RuntimeEngine, RuntimeSchema, Listener } from './types';

/** Runtime projections are independent of the source document and Editor session. */
export const createEngine = (schema: RuntimeSchema, app?: RuntimeEngine['app']): RuntimeEngine => {
  const listeners = new Map<string, Set<Listener>>();
  const contexts = new Map<string, Record<string, unknown>>();
  const globals = new Map<string, unknown>();
  let controller = new AbortController();

  const notify = (ids: string[]) => {
    for (const id of ids) listeners.get(id)?.forEach((listener) => listener());
  };

  const visible = (ids: string[], hidden: boolean) => {
    if (engine.disposed) return;
    const changed = [...new Set(ids)].filter(
      (id) => Object.hasOwn(engine.elements, id) && Boolean(engine.elements[id]?.hidden) !== hidden,
    );
    if (!changed.length) return;
    const next = { ...engine.elements };
    for (const id of changed) next[id] = { ...next[id]!, hidden };
    engine.elements = next;
    notify(changed);
  };

  const engine: RuntimeEngine = {
    app,
    elements: structuredClone(schema.elements),
    layouts: parseLayout(schema),
    injectionCallback: {},
    disposed: false,
    get signal() {
      return controller.signal;
    },
    activate: () => {
      engine.disposed = false;
      if (controller.signal.aborted) controller = new AbortController();
    },
    dispose: () => {
      engine.disposed = true;
      controller.abort();
      const { bindings } = materialSession(engine);
      for (const stop of bindings.values()) stop();
      bindings.clear();
    },
    subscribeElement: (id, listener) => {
      const group = listeners.get(id) ?? new Set<Listener>();
      listeners.set(id, group);
      group.add(listener);
      return () => {
        group.delete(listener);
        if (!group.size && listeners.get(id) === group) listeners.delete(id);
      };
    },
    setState: (changes) => {
      if (engine.disposed) return;
      const ids = Object.keys(changes).filter((id) => Object.hasOwn(engine.elements, id));
      if (!ids.length) return;
      const next = { ...engine.elements };
      for (const id of ids)
        next[id] = { ...next[id]!, props: { ...next[id]!.props, ...changes[id] } };
      engine.elements = next;
      notify(ids);
    },
    getState: (id) =>
      id
        ? (engine.elements[id]?.props ?? null)
        : Object.fromEntries(
            Object.entries(engine.elements).map(([key, value]) => [key, value.props]),
          ),
    showElements: (ids) => visible(ids, false),
    hiddenElements: (ids) => visible(ids, true),
    setContextValue: (id, value) => {
      if (!engine.disposed) contexts.set(id, { ...contexts.get(id), ...value });
    },
    getContextValue: (id) => contexts.get(id),
    setGlobalVariable: (name, value) => {
      if (!engine.disposed) globals.set(name, value);
    },
    getGlobalVariable: (name) => globals.get(name),
    injectCallback: (id, name, callback) => {
      const events = (engine.injectionCallback[id] ??= {});
      (events[name] ??= []).push(callback);
    },
  };
  // Keep mutable execution defaults independent of the immutable source document.
  for (const variable of schema.context.globalVariables) {
    let value: unknown = structuredClone(variable.defaultValue);
    if ((variable.type === 'object' || variable.type === 'array') && typeof value === 'string') {
      try {
        value = JSON.parse(value);
      } catch {
        value = undefined;
      }
    }
    engine.setGlobalVariable(variable.name, value);
  }

  return engine;
};
