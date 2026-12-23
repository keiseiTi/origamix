import { resolveAttributeEvents, resolveTabFields, collectFields } from './attribute-context';
import { useEditorContext } from '../../hooks/use-editor-context';
import { useToastManager } from '@origamix/ui';
import { resolveMaterialPanels } from '../../plugins/material-plugins';
import { editorSnapshot } from '../../core/editor-snapshots';
import type { EventFocusProps } from '../editor-layout/event-focus-target';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useMaterialCatalog } from '../../session/editor-environment';
import { SchemaUtils } from '../../schema/schema-utils';
import { useEditorStore, useEditorStoreApi } from '../../session/editor-context';
import { type ActiveElement } from '../../session/editor-store';
import type { Material } from '../../interfaces/material';

export const useAttributePanel = (focusTarget: EventFocusProps['focusTarget']) => {
  const store = useEditorStoreApi();
  const { activeElement, materialByType, schema, plugins, setActiveElement } = useEditorStore(
    useShallow((state) => ({
      activeElement: state.activeElement,
      materialByType: state.materialByType,
      schema: state.schema,
      plugins: state.plugins,
      setActiveElement: state.setActiveElement,
    })),
  );
  const editor = useEditorContext();
  const notifications = useToastManager();
  const [activePanel, setActivePanel] = useState(focusTarget ? 'events' : '0');
  const previousElementId = useRef(activeElement?.id);
  const material = activeElement?.material;
  const catalog = useMaterialCatalog();
  const element = activeElement ? schema.elements[activeElement.id] : undefined;
  const values = element?.props ?? {};
  const selectedId = activeElement?.id;
  const ancestorIds = useMemo(
    () => (selectedId ? SchemaUtils.getParents(schema, selectedId) : []),
    [schema, selectedId],
  );
  const tabFields = resolveTabFields(schema, ancestorIds);
  const { events, hiddenBindings } = resolveAttributeEvents(schema, selectedId, material, values);
  const manifest = catalog.find((item) => item.type === material?.type);
  const materialPanels =
    activeElement && element && material && manifest
      ? resolveMaterialPanels(
          {
            editor,
            material: editorSnapshot(material) as Material,
            manifest,
            elementId: activeElement.id,
            element: editorSnapshot(element),
            ancestors: ancestorIds.flatMap((elementId) => {
              const ancestor = schema.elements[elementId];
              const ancestorMaterial = ancestor && materialByType.get(ancestor.type);
              return ancestor && ancestorMaterial
                ? [
                    {
                      elementId,
                      element: editorSnapshot(ancestor),
                      material: editorSnapshot(ancestorMaterial) as Material,
                    },
                  ]
                : [];
            }),
          },
          plugins ?? [],
        )
      : (material?.editorConfig?.panels ?? []);

  const panels = [
    ...materialPanels.map((panel) => ({
      ...panel,
      configs: [...(panel.configs ?? []), ...(panel.title === '属性' ? tabFields : [])],
      kind: 'attributes' as const,
    })),
    ...(events?.length ? [{ title: '事件', kind: 'events' as const, events }] : []),
  ];

  const needsFields = panels.some(
    (panel) =>
      panel.kind === 'attributes' && panel.configs.some((config) => config.uiType === 'custom'),
  );
  const fields = useMemo(
    () => (selectedId && needsFields ? collectFields(schema, selectedId) : []),
    [schema, selectedId, needsFields],
  );
  useEffect(() => {
    if (previousElementId.current === activeElement?.id) return;
    previousElementId.current = activeElement?.id;
    setActivePanel('0');
  }, [activeElement?.id]);

  const parents = useMemo<ActiveElement[]>(() => {
    return [...ancestorIds]
      .reverse()
      .map((id) => {
        const parent = schema.elements[id];
        const parentMaterial = parent ? materialByType.get(parent.type) : undefined;
        return parent && parentMaterial
          ? ({
              id,
              type: parent.type,
              props: parent.props ?? {},
              material: parentMaterial,
            } as ActiveElement)
          : null;
      })
      .filter((item): item is ActiveElement => item !== null);
  }, [ancestorIds, materialByType, schema]);

  const update = (field: string, value: unknown): void => {
    if (!activeElement) return;
    const current = store.getState();
    if (
      current.activeElement?.id !== activeElement.id ||
      current.activeElement.type !== activeElement.type
    )
      return;
    try {
      const result = SchemaUtils.setElementProps(current.schema, activeElement.id, {
        [field]: value,
      });
      current.setSchema(result.schema, { historyGroup: `props:${activeElement.id}:${field}` });
    } catch (reason) {
      notifications.add({
        id: 'editor-attribute-error',
        type: 'error',
        title: reason instanceof Error ? reason.message : '属性修改失败',
      });
    }
  };

  return {
    activeElement,
    schema,
    material,
    values,
    hiddenBindings,
    fields,
    panels,
    parents,
    activePanel,
    setActivePanel,
    setActiveElement,
    update,
  };
};
