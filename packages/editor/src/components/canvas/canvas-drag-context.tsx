import { applyDrop } from './apply-drop';
import { locateDrop } from './drop-target';
import type { ReactNode } from 'react';
import type { createToastManager } from '@origamix/ui';

import type { DragElement } from '../../session/editor-store';
import { useEditorStoreApi } from '../../session/editor-context';
import { SchemaUtils } from '../../schema/schema-utils';
import { getGridCell } from './layout-axis';
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  getClientRect,
  pointerWithin,
  rectIntersection,
  type CollisionDetection,
} from '@dnd-kit/core';

const DROP_MEASURING = {
  droppable: {
    measure: (frame: HTMLElement) =>
      getClientRect(getGridCell(frame) ?? frame, { ignoreTransform: true }),
  },
};

export const CanvasDragContext = ({
  notifications,
  children,
}: {
  notifications: ReturnType<typeof createToastManager>;
  children?: ReactNode;
}) => {
  const store = useEditorStoreApi();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor),
  );

  const cancel = () => {
    store.getState().setDragElement(null);
    store.getState().setInsertPosition(null);
  };

  const collision: CollisionDetection = (args) => {
    const pointer = pointerWithin(args);
    const hits = pointer.length ? pointer : rectIntersection(args);
    const placeholder = hits.find((hit) => String(hit.id).endsWith('-placeholder'));

    if (placeholder) return [placeholder];
    const { schema } = store.getState();
    let best,
      depth = -1;
    for (const hit of hits) {
      const level = SchemaUtils.getDepth(schema, String(hit.id));
      if (level > depth) {
        best = hit;
        depth = level;
      }
    }
    return best ? [best] : [];
  };
  return (
    <DndContext
      sensors={sensors}
      measuring={DROP_MEASURING}
      collisionDetection={collision}
      onDragStart={(event) => {
        store.getState().setDragElement(event.active.data.current as DragElement);
      }}
      onDragMove={(event) => {
        const hit = locateDrop(store.getState(), event);
        store
          .getState()
          .setInsertPosition(hit?.position ? { id: hit.target.id, position: hit.position } : null);
      }}
      onDragCancel={cancel}
      onDragEnd={(event) => {
        try {
          const state = store.getState();
          const hit = locateDrop(state, event);
          if (hit) applyDrop(state, hit, event.delta);
        } catch (reason) {
          notifications.add({
            id: 'editor-drag-error',
            type: 'error',
            priority: 'high',
            title: reason instanceof Error ? reason.message : '移动失败，草稿已保留',
          });
        } finally {
          cancel();
        }
      }}
    >
      {children}
    </DndContext>
  );
};
