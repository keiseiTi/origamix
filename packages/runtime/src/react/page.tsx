import type { MaterialPackage } from '@origamix/shared';
import { RuntimeErrorBoundary } from './error-boundary';
import { usePageObservation } from './use-page-observation';
import { AppContext } from './app-context';
import { type RuntimeObservation, type RuntimeObserver } from '../core/observation';
import { usePageNavigation } from './page-navigation';
import { createPageEngine, createElementCallbacks } from '../core/page';
import type { RuntimeSchema as Schema, RuntimeEngine as Engine } from '../core/types';
import type { MaterialRegistry } from './types';
import {
  useMemo,
  useContext,
  useCallback,
  useState,
  useRef,
  useLayoutEffect,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { MaterialView, renderLayout } from './renderer';
import {
  DiagnosticsProvider,
  useRuntimeDiagnostic,
  type RuntimeDiagnosticsProps,
  type RuntimeDiagnostic,
} from './diagnostics';
export type { RuntimeDiagnostic, RuntimeOutcome } from './diagnostics';

export const findUnknownMaterialTypes = (schema: Schema, materials: MaterialRegistry): string[] => {
  return [...new Set(Object.values(schema.elements).map((element) => element.type))].filter(
    (type) => !(type in materials),
  );
};

/** Subscribe per element so another element's event never remounts a focused input. */
const RuntimeElement = ({
  id,
  engine,
  components,
  children,
}: {
  id: string;
  engine: Engine;
  components: MaterialRegistry;
  children?: ReactNode;
  tabKey?: unknown;
}): React.JSX.Element | null => {
  const subscribe = useCallback(
    (notify: () => void) => engine.subscribeElement(id, notify),
    [engine, id],
  );
  const getSnapshot = () => engine.elements[id];
  const element = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const callbacks = useMemo(() => createElementCallbacks(engine, id), [engine, id]);

  if (!element || element.hidden) return null;

  return (
    <MaterialView
      resetToken={element}
      root={engine.layouts.some((node) => node.id === id)}
      id={id}
      type={element.type}
      components={components}
      props={{ ...element.props, ...callbacks }}
    >
      {children}
    </MaterialView>
  );
};

const RuntimeTree = ({
  engine,
  components,
}: {
  engine: Engine;
  components: MaterialRegistry;
}): React.JSX.Element => {
  return (
    <>
      {renderLayout(engine.layouts, (node, children) => (
        <RuntimeElement
          key={node.id}
          id={node.id}
          engine={engine}
          components={components}
          tabKey={engine.elements[node.id]?.props.tabKey}
        >
          {children}
        </RuntimeElement>
      ))}
    </>
  );
};

const RuntimeCanvas = ({
  schema,
  installedMaterials,
  materials,
  observer,
  onFlowError,
}: {
  schema: Schema;
  installedMaterials?: readonly MaterialPackage[];
  materials: MaterialRegistry;
  observer?: RuntimeObserver;
  onFlowError?: (error: unknown) => void;
}): React.JSX.Element => {
  const app = useContext(AppContext);
  const navigation = usePageNavigation();
  const [failedSchema, setFailedSchema] = useState<Schema | null>(null);
  const activeSchema = useRef<Schema | null>(schema);
  const flowErrorHandler = useRef(onFlowError);

  useLayoutEffect(() => {
    flowErrorHandler.current = onFlowError;
  }, [onFlowError]);

  useLayoutEffect(() => {
    activeSchema.current = schema;
    return () => {
      activeSchema.current = null;
    };
  }, [schema]);

  const flowFailed = failedSchema === schema;

  const engine = useMemo(
    () =>
      createPageEngine({
        schema,
        installedMaterials,
        app,
        navigation,
        materials,
        observer,
        onError: (error) => {
          if (activeSchema.current !== schema) return;
          setFailedSchema(schema);
          flowErrorHandler.current?.(error);
        },
      }),
    [schema, installedMaterials, materials, navigation, observer, app],
  );

  useLayoutEffect(() => {
    engine.activate();
    return () => engine.dispose();
  }, [engine]);

  const flowDiagnostic = useMemo<RuntimeDiagnostic | null>(
    () =>
      flowFailed
        ? {
            code: 'FLOW_EXECUTION_ERROR',
            stage: 'event',
            safeMessage: '流程执行失败',
          }
        : null,
    [flowFailed],
  );
  useRuntimeDiagnostic(flowDiagnostic);

  return <RuntimeTree engine={engine} components={materials} />;
};

export interface OrigamixPageProps extends RuntimeDiagnosticsProps {
  onObservation?: (record: RuntimeObservation) => void;
  schema: Schema;
  installedMaterials?: readonly MaterialPackage[];
  materials: MaterialRegistry;
  onFlowError?: (error: unknown) => void;
  renderError?: (error: Error, retry: () => void) => ReactNode;
}

export const OrigamixPage = ({
  schema,
  installedMaterials,
  materials,
  onFlowError,
  onOutcome,
  onObservation,
  renderError,
  onDiagnosticsChange,
  onRenderError,
  renderElementError,
}: OrigamixPageProps): React.JSX.Element => {
  const observation = usePageObservation({ schema, materials, onObservation });
  return (
    <DiagnosticsProvider
      onOutcome={onOutcome}
      onDiagnosticsChange={(diagnostics) => {
        observation?.report(diagnostics);
        onDiagnosticsChange?.(diagnostics);
      }}
      onRenderError={onRenderError}
      renderElementError={renderElementError}
    >
      <RuntimeErrorBoundary renderError={renderError}>
        <RuntimeCanvas
          schema={schema}
          installedMaterials={installedMaterials}
          materials={materials}
          onFlowError={onFlowError}
          observer={observation?.observer}
        />
      </RuntimeErrorBoundary>
    </DiagnosticsProvider>
  );
};
