import { appDefaultValue, matchesAppType, type AppVariable } from '@origamix/shared';

// Stable snapshots for React and no mutable aliases across page boundaries.
const snapshot = (input: unknown, seen = new WeakSet<object>()): unknown => {
  if (
    input === null ||
    typeof input === 'string' ||
    typeof input === 'boolean' ||
    (typeof input === 'number' && Number.isFinite(input))
  )
    return input;
  if (typeof input !== 'object' || seen.has(input)) throw new Error('应用变量只接受 JSON 数据');
  seen.add(input);
  if (
    !Array.isArray(input) &&
    Object.getPrototypeOf(input) !== Object.prototype &&
    Object.getPrototypeOf(input) !== null
  )
    throw new Error('应用变量只接受普通对象');
  const result = Array.isArray(input)
    ? input.map((item) => snapshot(item, seen))
    : Object.fromEntries(Object.entries(input).map(([k, v]) => [k, snapshot(v, seen)]));
  seen.delete(input);
  return Object.freeze(result);
};

export const createAppStore = (variables: AppVariable[], signal: AbortSignal) => {
  const definitions = new Map(variables.map((v) => [v.name, v]));
  const values = new Map(variables.map((v) => [v.name, snapshot(appDefaultValue(v))]));
  const groups = new Map<string, Set<(value: unknown) => void>>();
  const requireVariable = (name: string) => {
    signal.throwIfAborted();
    const variable = definitions.get(name);
    if (!variable) throw new Error('未声明应用变量：' + name);
    return variable;
  };
  const get = (name: string) => {
    requireVariable(name);
    return values.get(name);
  };
  const setMany = (entries: Record<string, unknown>) => {
    signal.throwIfAborted();
    const updates = Object.entries(entries)
      .map(([name, value]) => {
        if (!matchesAppType(requireVariable(name).type, value))
          throw new Error('应用变量类型不匹配：' + name);
        return [name, snapshot(value)] as const;
      })
      .filter(([name, value]) => !Object.is(values.get(name), value));
    for (const [name, value] of updates) values.set(name, value);
    for (const [name] of updates) groups.get(name)?.forEach((fn) => fn(values.get(name)));
  };
  const set = (name: string, value: unknown) => setMany({ [name]: value });
  signal.addEventListener(
    'abort',
    () => {
      groups.clear();
      values.clear();
    },
    { once: true },
  );
  return Object.freeze({
    get,
    set,
    setMany,
    reset: (name: string) => set(name, appDefaultValue(requireVariable(name))),
    resetAll: () => setMany(Object.fromEntries(variables.map((v) => [v.name, appDefaultValue(v)]))),
    subscribe: (name: string, listener: (value: unknown) => void) => {
      requireVariable(name);
      const group = groups.get(name) ?? new Set();
      groups.set(name, group);
      group.add(listener);
      return () => {
        group.delete(listener);
      };
    },
  });
};
