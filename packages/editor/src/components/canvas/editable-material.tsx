import { useShallow } from 'zustand/react/shallow';
import { type ReactNode, type MouseEvent } from 'react';
import { type DesignElementProps } from '@origamix/runtime';
import { useDroppable } from '@dnd-kit/core';
import type { Material } from '../../interfaces/material';
import { useEditorStore } from '../../session/editor-context';

import type { CanvasProps } from './index';

export const EditableMaterial = ({
  element,
  overlayRoot,
  renderDropIndicator,
  renderElement,
}: { element: DesignElementProps; overlayRoot: HTMLElement | null } & Pick<
  CanvasProps,
  'renderDropIndicator' | 'renderElement'
>): ReactNode => {
  const { materialByType, selectElement, openOverlayIds, closeOverlay } = useEditorStore(
    useShallow((state) => ({
      materialByType: state.materialByType,
      selectElement: state.selectElement,
      openOverlayIds: state.openOverlayIds,
      closeOverlay: state.closeOverlay,
    })),
  );
  const material = materialByType.get(element.type);
  if (!material) throw new Error(`未知物料：${element.type}`);
  const overlay = material.editorConfig?.presentation === 'overlay';
  if (overlay && (!overlayRoot || !openOverlayIds.includes(element.id))) return null;

  const content = (
    <ElementWrapper
      element={element}
      material={material}
      overlay={overlay}
      overlayRoot={overlayRoot}
      closeOverlay={() => closeOverlay(element.id)}
      select={(event) => {
        event.stopPropagation();
        selectElement(element.id);
      }}
      renderDropIndicator={renderDropIndicator}
    />
  );

  const RenderElement = renderElement;
  const rendered = RenderElement ? (
    <RenderElement
      elementProps={{ ...element.props, 'data-element-id': element.id }}
      material={material}
    >
      {content}
    </RenderElement>
  ) : (
    content
  );
  return rendered;
};

const ElementWrapper = ({
  element,
  material,
  select,
  overlay,
  closeOverlay,
  overlayRoot,
  renderDropIndicator,
}: {
  overlayRoot: HTMLElement | null;
  overlay: boolean;
  closeOverlay: () => void;
  element: DesignElementProps;
  material: Material;
  select: (event: MouseEvent) => void;
} & Pick<CanvasProps, 'renderDropIndicator'>): ReactNode => {
  const openOverlayIds = useEditorStore((state) => state.openOverlayIds);
  const rootId = useEditorStore((state) => state.schema.layout.root);
  const { setNodeRef } = useDroppable({ id: element.id, data: { id: element.id, material } });

  // The shared Runtime layout node owns geometry in both design and run modes.
  return element.renderMaterial(
    {
      om_readonly: true,
      ...(overlay
        ? {
            om_designOpen: true,
            om_getDesignContainer: () =>
              overlayRoot!.querySelector<HTMLElement>(
                `[data-origamix-layout][data-element-id="${CSS.escape(rootId)}"]`,
              ) ?? overlayRoot!,
            om_onDesignClose: closeOverlay,
            om_designLayer: openOverlayIds.indexOf(element.id),
          }
        : {}),
      ...(material.acceptsChildren
        ? {
            om_dropPlaceholder: (
              <Placeholder
                element={element}
                material={material}
                select={select}
                renderDropIndicator={renderDropIndicator}
              />
            ),
          }
        : {}),
    },
    {
      ref: setNodeRef,
      onClick: select,
      ...(overlay
        ? { style: { pointerEvents: 'auto' } }
        : element.root
          ? { style: { position: 'relative' } }
          : {}),
    },
    overlay ? { framePlacement: 'content' } : undefined,
  );
};

const Placeholder = ({
  element,
  material,
  select,
  renderDropIndicator,
}: { element: DesignElementProps; material: Material; select: (event: MouseEvent) => void } & Pick<
  CanvasProps,
  'renderDropIndicator'
>): React.JSX.Element => {
  const { setNodeRef, isOver } = useDroppable({
    id: `${element.id}-placeholder`,
    data: { id: element.id, material },
  });
  return (
    <div ref={setNodeRef} onClick={select} className='size-full min-h-20'>
      {renderDropIndicator?.({ material, isDragOver: isOver }) ?? '请拖入物料'}
    </div>
  );
};
