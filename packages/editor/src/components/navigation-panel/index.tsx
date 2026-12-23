import { useShallow } from 'zustand/react/shallow';
import { getElementLabel } from '@origamix/shared';
import { SchemaUtils } from '../../schema/schema-utils';
import { useEditorStore } from '../../session/editor-context';
import { type ActiveElement } from '../../session/editor-store';
import { useMemo, useState } from 'react';
import { BlockPanel } from './block-panel';
import { MaterialPanel } from './material-panel';
import type { MaterialGroup } from '../../interfaces/material';
import type { EventFocusProps } from '../editor-layout/event-focus-target';
import type { EventTarget } from '../../flow-editor/flow-graph';
import { OutlineItem, type OutlineNode } from './outline-item';

export const NavigationPanel = ({
  groups,
  onEditEvent,
  focusTarget,
  onFocusRestored,
}: {
  groups: MaterialGroup[];
  onEditEvent: (target: EventTarget) => void;
} & EventFocusProps): React.JSX.Element => {
  const { schema, materialByType, activeElement, setActiveElement } = useEditorStore(
    useShallow((state) => ({
      schema: state.schema,
      materialByType: state.materialByType,
      activeElement: state.activeElement,
      setActiveElement: state.setActiveElement,
    })),
  );
  const [activeTab, setActiveTab] = useState<'materials' | 'blocks' | 'outline'>(
    focusTarget ? 'outline' : 'materials',
  );

  const outline = useMemo<OutlineNode[]>(() => {
    const buildNode = (id: string): OutlineNode | null => {
      const element = schema.elements[id];
      const material = element ? materialByType.get(element.type) : undefined;
      if (!element || !material) return null;
      const parents = SchemaUtils.getParents(schema, id)
        .map((parentId) => {
          const parent = schema.elements[parentId];
          const parentMaterial = parent ? materialByType.get(parent.type) : undefined;
          return parent && parentMaterial
            ? ({
                id: parentId,
                type: parent.type,
                props: parent.props ?? {},
                material: parentMaterial,
              } as ActiveElement)
            : null;
        })
        .filter((item): item is ActiveElement => item !== null);
      return {
        activeElement: {
          id,
          type: element.type,
          props: element.props ?? {},
          material,
          parents,
        },
        title: getElementLabel(
          id,
          element,
          typeof material?.title === 'string' ? material.title : undefined,
        ),
        events: (material.contextConfig?.events ?? []).map((event) => ({
          elementId: id,
          event: event.name,
          label: event.description || event.name,
        })),
        children: (schema.layout.structure[id] ?? [])
          .map(buildNode)
          .filter((item): item is OutlineNode => item !== null),
      };
    };
    const root = buildNode(schema.layout.root);
    return root ? [root] : [];
  }, [materialByType, schema]);

  return (
    <aside className='flex h-full w-60 shrink-0 flex-col border-r border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950'>
      <div className='flex h-10 items-end justify-between border-b border-zinc-200 px-2 dark:border-zinc-800'>
        <div className='flex h-full items-end gap-1' role='tablist' aria-label='左侧面板'>
          {(
            [
              ['materials', '物料'],
              ['blocks', '组合模块'],
              ['outline', '大纲树'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type='button'
              role='tab'
              aria-selected={activeTab === key}
              className={`h-full border-b-2 px-2 text-xs font-medium ${activeTab === key ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
              onClick={() => setActiveTab(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className='min-h-0 flex-1'>
        {activeTab === 'materials' ? (
          <MaterialPanel groups={groups} />
        ) : activeTab === 'blocks' ? (
          <BlockPanel />
        ) : outline.length ? (
          <ul className='p-2'>
            {outline.map((node) => (
              <OutlineItem
                key={node.activeElement.id}
                node={node}
                selectedId={activeElement?.id}
                onSelect={setActiveElement}
                onEditEvent={onEditEvent}
                focusTarget={focusTarget}
                onFocusRestored={onFocusRestored}
              />
            ))}
          </ul>
        ) : (
          <p className='p-4 text-center text-xs text-muted-foreground'>暂无页面结构</p>
        )}
      </div>
    </aside>
  );
};
