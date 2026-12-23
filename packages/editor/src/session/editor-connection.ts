import type { StoreApi } from 'zustand/vanilla';
import type { EditorStoreState } from './editor-store';
import type { EditorInstance } from '../interfaces/editor-instance';
import { startEditorPlugins } from '../plugins/plugin-host';
import { createSchemaTransform } from '../plugins/schema-plugins';

export type Connection = { unsubscribe: Set<() => void>; modeRequest: number; ready: boolean };

// Plugin commands belong to a specific connection and must expire even if the editor reconnects.
export const createEditorConnection = (store: StoreApi<EditorStoreState>) => {
  let active: Connection | undefined;
  const current = (scope?: Connection) => {
    if (!active || (scope && active !== scope)) throw new Error('Editor session is unavailable');
    return active;
  };
  const ready = (scope?: Connection) => {
    const connection = current(scope);
    if (!connection.ready) throw new Error('插件初始化期间不能修改编辑会话');
    return connection;
  };
  const subscribe = (scope: Connection | undefined, onSubscribe: () => () => void) => {
    const session = current(scope);
    const stop = onSubscribe();
    const unsubscribe = () => {
      stop();
      session.unsubscribe.delete(unsubscribe);
    };
    session.unsubscribe.add(unsubscribe);
    return unsubscribe;
  };
  return {
    current,
    ready,
    subscribe,
    isActive: (scope: Connection) => active === scope,
    connect: (createFacade: (scope: Connection) => EditorInstance) => {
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
