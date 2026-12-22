import type { StoreApi } from 'zustand/vanilla';
import type { EditorStoreState } from './editor-store';
import type { EditorInstance } from '../interfaces/editor-instance';
import type { CreateEditorOptions } from '../interfaces/editor';
import { startEditorPlugins } from '../plugins/plugin-host';
import { createSchemaTransform } from '../plugins/schema-plugins';
import { createEditorOperations } from './editor-operations';

export type EditorViewCallbacks = Pick<CreateEditorOptions, 'beforeViewChange' | 'onViewChange'>;

/** One command facade for one store. Async commands expire when its provider detaches. */
export const createEditorCommands = (
  store: StoreApi<EditorStoreState>,
  initialCallbacks: EditorViewCallbacks = {},
) => {
  type Connection = { unsubscribe: Set<() => void>; modeRequest: number; ready: boolean };
  let active: Connection | undefined;
  let callbacks = initialCallbacks;
  const createFacade = (scope?: Connection): EditorInstance => {
    const current = () => {
      if (!active || (scope && scope !== active)) throw new Error('Editor session is unavailable');
      return active;
    };
    const assertReady = () => {
      const connection = current();
      if (!connection.ready) throw new Error('插件初始化期间不能修改编辑会话');
      return connection;
    };
    const read = () => {
      current();
      return store.getState();
    };
    const write = () => {
      assertReady();
      const state = store.getState();
      state.assertCanMutate();
      return state;
    };

    return {
      ...createEditorOperations(read, write, assertReady),
      on: (event, listener) => {
        const session = current();
        const stop = store.getState().on(event, listener);
        const unsubscribe = () => {
          stop();
          session.unsubscribe.delete(unsubscribe);
        };
        session.unsubscribe.add(unsubscribe);
        return unsubscribe;
      },
      undo: () => write().undo(),
      redo: () => write().redo(),
      setSchema: (schema) => write().setSchema(schema, { source: scope ? 'plugin' : 'external' }),
      setMode: async (mode) => {
        const session = assertReady();
        const request = ++session.modeRequest;
        if (store.getState().mode === mode) return;
        await callbacks.beforeViewChange?.(mode);
        if (active !== session) throw new Error('编辑会话已切换，请重试');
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
    connect: () => {
      if (active) throw new Error('同一个编辑器实例只能连接一个画布');
      const session: Connection = { unsubscribe: new Set(), modeRequest: 0, ready: false };
      active = session;
      const plugins = store.getState().plugins ?? [];
      const dispose = startEditorPlugins(plugins, createFacade(session), () => {
        active = undefined;
        store.setState({ transformSchema: undefined });
        for (const unsubscribe of session.unsubscribe) unsubscribe();
      });
      store.setState({
        transformSchema: plugins.some(({ schema }) => schema?.beforeChange)
          ? createSchemaTransform(plugins)
          : undefined,
      });
      session.ready = true;
      return dispose;
    },
  };
};
