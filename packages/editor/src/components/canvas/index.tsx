import { EditableMaterial } from './editable-material';
import { useMemo, type ReactNode } from 'react';
import { DesignRenderer } from '@origamix/runtime';
import type { Material } from '../../interfaces/material';
import { useEditorStore } from '../../session/editor-context';
import { SelectionOverlay } from './selection-overlay';

export interface DropPlaceholderProps {
  isDragOver: boolean;
  material: Material;
}

export interface EnhancedComponentProps {
  children: React.JSX.Element;
  elementProps: Record<string, unknown>;
  material: Material;
}

export interface CanvasProps {
  className?: string;
  renderDropIndicator?: (props: DropPlaceholderProps) => ReactNode;
  renderElement?: (props: EnhancedComponentProps) => ReactNode;
  renderOverlayContent?: () => ReactNode;
}

export const CanvasEditor = ({
  className,
  renderDropIndicator,
  renderElement,
  renderOverlayContent,
}: CanvasProps): React.JSX.Element => {
  const canvasRoot = useEditorStore((state) => state.canvasRoot);
  const schema = useEditorStore((state) => state.schema);
  const materials = useEditorStore((state) => state.materials);
  const setCanvasRoot = useEditorStore((state) => state.setCanvasRoot);
  const components = useMemo(
    () => Object.fromEntries(materials.map((material) => [material.type, material.Component])),
    [materials],
  );

  return (
    <div
      ref={setCanvasRoot}
      className={className}
      data-editor-canvas='true'
      style={{ position: 'relative', overflow: 'hidden' }}
      onClickCapture={(event) => {
        if ((event.target as HTMLElement).closest('a,button[type="submit"]'))
          event.preventDefault();
      }}
    >
      <div className='size-full overflow-auto'>
        <DesignRenderer
          schema={schema}
          materials={components}
          renderElement={(element) => (
            <EditableMaterial
              key={element.id}
              element={element}
              overlayRoot={canvasRoot}
              renderDropIndicator={renderDropIndicator}
              renderElement={renderElement}
            />
          )}
        />
      </div>
      <SelectionOverlay renderContent={renderOverlayContent} />
    </div>
  );
};
