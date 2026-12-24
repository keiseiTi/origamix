import { materialSession } from './material-session';
import { resolveHyperContext } from './execute';
import { commitMaterialProps } from './material-state';
import type { RuntimeEngine } from './types';

export const bindProperty = (
  engine: RuntimeEngine,
  id: string,
  prop: string,
  reference?: string,
) => {
  const key = id + ':' + prop;
  const active = materialSession(engine).bindings;
  active.get(key)?.();
  active.delete(key);
  if (!reference || !engine.app) return;
  const refresh = () => {
    const value = resolveHyperContext({ engine, data: {} }, reference);
    commitMaterialProps(engine, { [id]: { [prop]: value } });
  };
  active.set(key, engine.app.store.subscribe(reference.split('.')[1]!, refresh));
};
