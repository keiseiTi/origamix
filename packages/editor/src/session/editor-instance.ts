import type { StoreApi } from 'zustand/vanilla';
import type { EditorStoreState } from './editor-store';
import type { EditorInstance } from '../interfaces/editor-instance';
import type { CreateEditorOptions } from '../interfaces/editor';
import { createEditorConnection, type Connection } from './editor-connection';
import { createEditorOperations } from './editor-operations';

export type EditorViewCallbacks = Pick<CreateEditorOptions, 'beforeViewChange' | 'onViewChange'>;

/** One command facade for one store. Async commands expire when its provider detaches. */
export const createEditorCommands = (
  store: StoreApi<EditorStoreState>,
  initialCallbacks: EditorViewCallbacks = {},
) => {
  const connection = createEditorConnection(store);
  let callbacks = initialCallbacks;
  const createFacade = (scope?: Connection): EditorInstance => {
    const readyState = () => {
      connection.ready(scope);
      return store.getState();
    };
    const read = () => {
      connection.current(scope);
      return store.getState();
    };
    const write = () => {
      const state = readyState();
      state.assertCanMutate();
      return state;
    };

    return {
      ...createEditorOperations(read, write, readyState),
      on: (event, listener) =>
        connection.subscribe(scope, () => store.getState().on(event, listener)),
      undo: () => readyState().undo(),
      redo: () => readyState().redo(),
      setSchema: (schema) =>
        readyState().setSchema(schema, { source: scope ? 'plugin' : 'external' }),
      setMode: async (mode) => {
        const session = connection.ready(scope);
        const request = ++session.modeRequest;
        if (store.getState().mode === mode) return;
        await callbacks.beforeViewChange?.(mode);
        if (!connection.isActive(session)) throw new Error('编辑会话已切换，请重试');
        if (request !== session.modeRequest) return;
        if (store.getState().mode === mode) return;
        store.setState({ mode });
        callbacks.onViewChange?.(mode);
      },
    };
  };

  return {
    editor: createFacade(),
    updateCallbacks: (next: EditorViewCallbacks) => {
      callbacks = next;
    },
    connect: () => connection.connect(createFacade),
  };
};
