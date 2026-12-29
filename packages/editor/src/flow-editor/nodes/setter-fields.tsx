import { nanoid } from 'nanoid';
import { getElementLabel } from '@origamix/shared';
import { useFlowEditorSession } from '../flow-editor-context';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button, Switch, FieldLabel } from '@origamix/ui';

import { FlowSelect } from '../flow-select';
import { HyperInput } from './hyper-value-input';
import { asRecord } from './hyper-value-utils';
import { defaultNodeProps } from './node-catalog';

type FlowSession = ReturnType<typeof useFlowEditorSession>;

// The manifest grants write/action access. Editor controls supply display labels only.
const targetFields = (
  { materials, catalog }: FlowSession,
  elementType: string | undefined,
  method: boolean,
) => {
  const manifest = catalog.find((item) => item.type === elementType);
  if (method) return manifest?.context.actions ?? [];
  const material = materials.find((item) => item.type === elementType);
  const fieldLabels = new Map(
    (material?.editorConfig?.panels ?? []).flatMap((panel) =>
      (panel.configs ?? []).map((field) => [field.field, field.label] as const),
    ),
  );
  return (manifest?.context.writable ?? []).map((field) => ({
    ...field,
    description: String(fieldLabels.get(field.name) || field.description || field.name),
  }));
};
const variableOptions = (variables: readonly { name: string }[] | undefined) =>
  (variables ?? []).map(({ name }) => ({ value: name, label: name }));

export const SettersFields = ({
  type,
  properties,
  onChange,
}: {
  type: string;
  properties: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
}): React.JSX.Element => {
  const session = useFlowEditorSession();
  const { schema, materials, pageNavigation, application } = session;
  const global = type === 'setGlobalVariable';
  const method = type === 'emitElementAction';
  const setters: Record<string, unknown>[] = Array.isArray(properties.setters)
    ? properties.setters.map(asRecord)
    : [];
  const [keys, setKeys] = useState(() => setters.map(() => nanoid()));
  const patch = (index: number, value: Record<string, unknown>): void =>
    onChange({
      setters: setters.map((setter, i) => (i === index ? { ...setter, ...value } : setter)),
    });
  const label = global ? '全局变量设置' : method ? '触发元素方法' : '元素属性设置';

  const elementOptions = global
    ? []
    : Object.entries(schema.elements).map(([id, item]) => {
        const title = materials.find((material) => material.type === item.type)?.title ?? item.type;
        return { value: id, label: getElementLabel(id, item, String(title)) };
      });
  const appVariables = variableOptions(pageNavigation?.appVariables);
  const pageVariables = variableOptions(schema.context?.globalVariables);
  return (
    <div className='space-y-3'>
      {global &&
        !schema.context?.globalVariables?.length &&
        !pageNavigation?.appVariables?.length && (
          <p className='text-xs text-muted-foreground'>请先在项目设置或页面工具中定义变量。</p>
        )}
      {setters.map((setter, index) => {
        const source = asRecord(setter.value);
        const canFollow =
          type === 'setElementProps' &&
          source.type === 'contextValue' &&
          String(source.value).startsWith('app.');
        const element = schema.elements[String(setter.elementId ?? '')];

        const fields = global ? [] : targetFields(session, element?.type, method);
        const variables = setter.scope === 'app' ? appVariables : pageVariables;
        return (
          <div key={keys[index] ?? index} className='space-y-2 rounded-md border border-border p-2'>
            <div className='flex items-center justify-between'>
              <span className='text-xs font-medium'>
                {label} {index + 1}
              </span>
              <Button
                variant='ghost'
                size='icon-sm'
                aria-label={`删除${label} ${index + 1}`}
                onClick={() => {
                  onChange({ setters: setters.filter((_, i) => i !== index) });
                  setKeys((current) => current.filter((_, i) => i !== index));
                }}
              >
                <Trash2 size={13} />
              </Button>
            </div>
            {global && !application && (
              <FlowSelect
                label={'变量作用域 ' + (index + 1)}
                value={String(setter.scope ?? 'page')}
                options={[
                  { value: 'page', label: '页面变量' },
                  { value: 'app', label: '应用变量' },
                ]}
                onChange={(scope) => patch(index, { scope, name: '' })}
              />
            )}
            <FieldLabel>{global ? '全局变量' : '目标组件'}</FieldLabel>
            <FlowSelect
              label={`${label} ${index + 1} ${global ? '全局变量' : '目标组件'}`}
              value={String(global ? (setter.name ?? '') : (setter.elementId ?? ''))}
              options={global ? variables : elementOptions}
              onChange={(value) =>
                patch(
                  index,
                  global
                    ? { name: value }
                    : { elementId: value, ...(method ? { methodName: '' } : { propName: '' }) },
                )
              }
            />
            {!global && (
              <>
                <FieldLabel>{method ? '方法' : '属性'}</FieldLabel>
                <FlowSelect
                  label={`${label} ${index + 1} ${method ? '方法' : '属性'}`}
                  value={String(method ? (setter.methodName ?? '') : (setter.propName ?? ''))}
                  options={fields.map((field) => ({
                    value: field.name,
                    label: field.description || field.name,
                  }))}
                  onChange={(value) =>
                    patch(index, method ? { methodName: value } : { propName: value })
                  }
                />
                {fields.length === 0 && (
                  <p className='text-xs text-muted-foreground'>
                    {element ? `此组件没有公开的${method ? '方法' : '属性'}` : '请先选择组件'}
                  </p>
                )}
              </>
            )}
            <HyperInput
              label={method ? '方法参数' : '设置值'}
              value={setter.value}
              onChange={(value) =>
                patch(index, {
                  value,
                  ...(type === 'setElementProps' &&
                  !(value.type === 'contextValue' && value.value.startsWith('app.'))
                    ? { follow: false }
                    : {}),
                })
              }
            />
            {canFollow && (
              <FieldLabel className='flex items-center gap-2'>
                <Switch
                  aria-label='跟随应用变量更新'
                  checked={setter.follow === true}
                  onCheckedChange={(follow) => patch(index, { follow })}
                />
                跟随应用变量更新
              </FieldLabel>
            )}
          </div>
        );
      })}
      <Button
        variant='outline'
        size='sm'
        className='w-full'
        onClick={() => {
          onChange({
            setters: [
              ...setters,
              (defaultNodeProps(type, application).setters as Record<string, unknown>[])[0]!,
            ],
          });
          setKeys((current) => [...current, nanoid()]);
        }}
      >
        <Plus size={13} />
        添加{label}
      </Button>
    </div>
  );
};
