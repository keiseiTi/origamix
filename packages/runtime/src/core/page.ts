import { resolveRuntimePage, type MaterialPackage } from '@origamix/shared';
import { createEngine } from './engine';
import { withFlowEngine } from './flow';
import { createLogicNodes } from './logic-nodes';
import { installMaterialState } from './material-state';
import type { RuntimeObserver } from './observation';
import { bindPageNavigation, type PageNavigation } from './page-navigation';
import type { RuntimeEngine, RuntimeSchema } from './types';

export const createPageEngine = ({
  schema: source,
  installedMaterials = [],
  app,
  navigation,
  materials,
  observer,
  onError,
}: {
  schema: RuntimeSchema;
  installedMaterials?: readonly MaterialPackage[];
  app?: RuntimeEngine['app'];
  navigation: PageNavigation | null;
  materials: Record<string, unknown>;
  observer?: RuntimeObserver;
  onError?: (error: unknown) => void;
}): RuntimeEngine => {
  let schema = source;
  if (
    source.imports?.length ||
    Object.values(source.elements).some(
      (e) => e.type.startsWith('code_') || e.type === 'schemaReference',
    )
  ) {
    schema = resolveRuntimePage(source, installedMaterials);
  }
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
