import { nanoid } from 'nanoid';
import { type OrigamixPageSchema } from '@origamix/shared';
import type { EditorChangeOptions, EditorEvents } from '../interfaces/editor-operation';
import { editorSnapshot } from './editor-snapshots';
import { describeEditorChanges } from './describe-editor-changes';

export const createEditorEvents = () => {
  type Notifications = EditorEvents & { commit: undefined };
  const listeners = new Map<keyof Notifications, Set<(event: never) => void>>();
  let notifying = false;

  const guard = (): void => {
    if (notifying) throw new Error('不能在编辑通知中同步修改页面');
  };

  const emit = <K extends keyof Notifications>(type: K, payload: Notifications[K]): void => {
    if (!listeners.get(type)?.size) return;
    const snapshot = editorSnapshot(payload);
    const previous = notifying;
    notifying = true;
    try {
      for (const listener of [...(listeners.get(type) ?? [])]) {
        if (!listeners.get(type)?.has(listener)) continue;
        try {
          const result: unknown = listener(snapshot as never);
          if (result instanceof Promise)
            void result.catch(() =>
              console.error('Editor observer failed; accepted draft retained'),
            );
        } catch {
          console.error('Editor observer failed; accepted draft retained');
        }
      }
    } finally {
      notifying = previous;
    }
  };

  return {
    guard,
    on: <K extends keyof Notifications>(
      type: K,
      listener: (event: Notifications[K]) => void,
    ): (() => void) => {
      let group = listeners.get(type);
      if (!group) {
        group = new Set();
        listeners.set(type, group);
      }
      group.add(listener as (event: never) => void);
      return () => {
        group.delete(listener as (event: never) => void);
        if (!group.size && listeners.get(type) === group) listeners.delete(type);
      };
    },
    selection: (
      previousElementId: string | null,
      elementId: string | null,
      source: EditorEvents['selectionChange']['source'] = 'canvas',
    ): void => {
      if (previousElementId !== elementId)
        emit('selectionChange', {
          transactionId: nanoid(),
          source,
          previousElementId,
          elementId,
        });
    },
    change: (
      before: OrigamixPageSchema,
      after: OrigamixPageSchema,
      options: EditorChangeOptions = {},
      selection?: { previousElementId: string | null; elementId: string | null },
    ): void => {
      if (!listeners.size) return;
      const meta = { transactionId: nanoid(), source: options.source ?? 'panel' };
      const changes = [...listeners.keys()].some(
        (key) => key !== 'selectionChange' && key !== 'commit',
      )
        ? describeEditorChanges(before, after, options.movedElementId)
        : [];
      // Hold the guard over the complete transaction, including all granular notifications.
      const previous = notifying;
      notifying = true;
      try {
        for (const change of changes) {
          const { type, ...payload } = change;
          emit(type, { ...meta, ...payload } as EditorEvents[typeof type]);
        }
        if (selection && selection.previousElementId !== selection.elementId)
          emit('selectionChange', { ...meta, ...selection });
        if (listeners.has('change'))
          emit('change', {
            ...meta,
            before,
            after,
            changes,
            ...(options.historyGroup ? { historyGroup: options.historyGroup } : {}),
          });
        emit('commit', undefined);
      } finally {
        notifying = previous;
      }
    },
  };
};
