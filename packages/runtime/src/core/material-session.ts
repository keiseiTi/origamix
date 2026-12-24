import type { RuntimeMaterialMetadata } from '@origamix/shared';
import type { RuntimeEngine } from './types';

interface MaterialSession {
  catalog?: Readonly<Record<string, RuntimeMaterialMetadata>>;
  values?: Record<string, Record<string, unknown>>;
  bindings: Map<string, () => void>;
}

// Keep the registry and subscription handles private to each engine.
const sessions = new WeakMap<RuntimeEngine, MaterialSession>();
export const materialSession = (engine: RuntimeEngine): MaterialSession => {
  let session = sessions.get(engine);
  if (!session) {
    session = { bindings: new Map() };
    sessions.set(engine, session);
  }
  return session;
};
