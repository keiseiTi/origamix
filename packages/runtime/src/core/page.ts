import { expandMaterialReferences, isPageSchema } from '@origamix/shared';
import { createEngine } from './engine';
import { withFlowEngine } from './flow';
import { createLogicNodes } from './logic-nodes';
import { installMaterialState } from './material-state';
import type { RuntimeObserver } from './observation';
import { bindPageNavigation, type PageNavigation } from './page-navigation';
import type { RuntimeEngine, RuntimeSchema } from './types';

export const createPageEngine = ({
  schema: source,
  app,
  navigation,
  materials,
  observer,
  onError,
}: {
  schema: RuntimeSchema;
  app?: RuntimeEngine['app'];
  navigation: PageNavigation | null;
  materials: Record<string, unknown>;
  observer?: RuntimeObserver;
  onError?: (error: unknown) => void;
}): RuntimeEngine => {
  const schema =
    source.imports?.length && isPageSchema(source) ? expandMaterialReferences(source) : source;
  const engine = createEngine(schema, app);
  bindPageNavigation(engine, navigation);
  installMaterialState(engine, materials);
  withFlowEngine({
    engine,
    schema,
    observer,
    logicNodes: { start: () => undefined, ...createLogicNodes() },
    onError,
  });

  return engine;
};

export const createElementCallbacks = (engine: RuntimeEngine, id: string) =>
  Object.fromEntries(
    Object.entries(engine.injectionCallback[id] ?? {}).map(([event, handlers]) => [
      event,
      (...args: unknown[]) => {
        let result: unknown;
        for (const handler of handlers) {
          const value = handler(...args);
          if (result === undefined) result = value;
        }
        return result;
      },
    ]),
  );
