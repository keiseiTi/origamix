import type { OrigamixApp } from './app/create-app';
import type { RuntimeObservationData } from './observation';
import type { OrigamixPageSchema } from '@origamix/shared';

/** Accept JSON module inference for extension metadata. */
export type RuntimeSchema = Omit<OrigamixPageSchema, 'extensions'> & {
  extensions: Record<string, unknown>;
};
export type LayoutNode = { id: string; children: LayoutNode[] };
export type RuntimeElementState = {
  type: string;
  props: Record<string, unknown>;
  hidden?: boolean;
};
export type Listener = (...args: unknown[]) => unknown;

export interface RuntimeEngine {
  readonly app?: OrigamixApp;
  elements: Record<string, RuntimeElementState>;
  layouts: LayoutNode[];
  injectionCallback: Record<string, Record<string, Listener[]>>;
  disposed: boolean;
  signal: AbortSignal;
  activate: () => void;
  dispose: () => void;
  subscribeElement: (id: string, listener: Listener) => () => void;
  setState: (state: Record<string, Record<string, unknown>>) => void;
  getState: (id?: string) => Record<string, unknown> | null;
  showElements: (ids: string[]) => void;
  hiddenElements: (ids: string[]) => void;
  setContextValue: (id: string, value: Record<string, unknown>) => void;
  getContextValue: (id: string) => Record<string, unknown> | undefined;
  setGlobalVariable: (name: string, value: unknown) => void;
  getGlobalVariable: (name: string) => unknown;
  injectCallback: (id: string, name: string, callback: Listener) => void;
}

export interface FlowExecuteContext<T> {
  data: T;
  engine: RuntimeEngine;
  event?: Readonly<{ payload: unknown }>;
  lastReturnedVal?: Record<string, unknown>;
  signal?: AbortSignal;
  observeRequest?: (
    record: Omit<
      Extract<RuntimeObservationData, { kind: 'request' }>,
      'kind' | 'executionId' | 'nodeId'
    >,
  ) => void;
}

export type LogicNodes = Record<
  string,
  (context: FlowExecuteContext<Record<string, unknown>>) => unknown
>;
