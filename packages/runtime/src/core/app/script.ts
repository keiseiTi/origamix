import type { OrigamixApp } from './create-app';

// A detached page must not retain write access through an async callback.
export const scriptContext = ({ store, auth }: OrigamixApp, signal: AbortSignal) => {
  const guard =
    <T extends unknown[], R>(fn: (...args: T) => R) =>
    (...args: T) => {
      signal.throwIfAborted();
      return fn(...args);
    };
  return Object.freeze({
    store: Object.freeze({
      get: guard(store.get),
      set: guard(store.set),
      setMany: guard(store.setMany),
      reset: guard(store.reset),
      resetAll: guard(store.resetAll),
    }),
    auth: Object.freeze({
      setToken: guard(auth.setToken),
      clear: guard(auth.clear),
      setAuthenticated: guard(auth.setAuthenticated),
      isAuthenticated: guard(auth.isAuthenticated),
    }),
  });
};
