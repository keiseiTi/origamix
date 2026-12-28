import { getElementLabel } from '@origamix/shared';
import type LogicFlow from '@logicflow/core';
import { useFlowEditorSession } from '../flow-editor-context';
import { Checkbox, FieldLabel } from '@origamix/ui';
import { FlowSelect } from '../flow-select';
import { HyperInput } from './hyper-value-input';

type Fields = { node: LogicFlow.NodeData; onChange: (patch: Record<string, unknown>) => void };

export const ElementFields = ({ node, onChange }: Fields) => {
  const { schema, materials, catalog } = useFlowEditorSession();
  const { type } = node;
  const properties = node.properties ?? {};
  const elementOptions = Object.entries(schema.elements).map(([id, item]) => ({
    value: id,
    label: getElementLabel(
      id,
      item,
      String(materials.find((material) => material.type === item.type)?.title ?? item.type),
    ),
  }));
  const portalOptions = elementOptions.filter(
    (item) =>
      catalog.find((manifest) => manifest.type === schema.elements[item.value]?.type)?.role ===
      'overlay',
  );
  const ids = Array.isArray(properties.elementIds) ? properties.elementIds : [];

  return (
    <>
      {' '}
      {type === 'visibleElement' && (
        <>
          <FieldLabel>目标组件（可多选）</FieldLabel>
          <div className='max-h-48 space-y-2 overflow-auto rounded-md border border-border p-2'>
            {elementOptions.map((option) => (
              <label key={option.value} className='flex items-center gap-2 text-xs'>
                <Checkbox
                  checked={ids.includes(option.value)}
                  onCheckedChange={(checked) =>
                    onChange({
                      elementIds: checked
                        ? [...ids, option.value]
                        : ids.filter((id) => id !== option.value),
                    })
                  }
                />
                <span className='truncate'>{option.label}</span>
              </label>
            ))}
          </div>
          <HyperInput
            label='显隐设置'
            showTypes={['boolean', 'expression', 'function']}
            value={properties.value ?? true}
            onChange={(value) => onChange({ value })}
          />
          <p className='text-xs text-muted-foreground'>
            true 显示，false 隐藏；可绑定全局变量或前序节点返回值。
          </p>
        </>
      )}
      {(type === 'openModalDrawer' || type === 'closeModalDrawer') && (
        <>
          <FieldLabel>弹窗 / 抽屉</FieldLabel>
          <FlowSelect
            label='弹窗或抽屉'
            value={String(properties.elementId ?? '')}
            options={portalOptions}
            onChange={(elementId) => onChange({ elementId })}
          />
          {portalOptions.length === 0 && (
            <p className='text-xs text-muted-foreground'>请先在视图中添加弹窗或抽屉组件。</p>
          )}
        </>
      )}
    </>
  );
};
