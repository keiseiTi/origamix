import type LogicFlow from '@logicflow/core';
import { useFlowEditorSession } from '../flow-editor-context';
import { FieldLabel, Input } from '@origamix/ui';
import { FlowSelect } from '../flow-select';
import { getFlowNodeManifest } from '@origamix/shared';
import { SettersFields } from './setter-fields';
import { HyperInput } from './hyper-value-input';
import { ElementFields } from './element-fields';
import { RequestFields } from './request-fields';

export const NodeProperties = ({
  node,
  onChange,
  eventLabel,
}: {
  node: LogicFlow.NodeData;
  onChange: (patch: Record<string, unknown>) => void;
  eventLabel?: string;
}): React.JSX.Element => {
  const { pageNavigation } = useFlowEditorSession();
  const properties = node.properties ?? {};
  const type = node.type;
  const definition = getFlowNodeManifest(String(type));
  return (
    <div className='space-y-3'>
      <div className='space-y-1.5'>
        <FieldLabel htmlFor={`node-title-${node.id}`}>节点别名</FieldLabel>
        <Input
          id={`node-title-${node.id}`}
          value={String(properties.title ?? '')}
          placeholder={definition?.title}
          onChange={(event) => onChange({ title: event.target.value })}
        />
      </div>
      {definition && <p className='text-xs text-muted-foreground'>{definition.description}</p>}
      {type === 'start' && (
        <p className='text-xs text-muted-foreground'>
          {eventLabel ?? '事件'}触发后，从此节点开始执行。开始节点不可删除。
        </p>
      )}
      {['setElementProps', 'setGlobalVariable', 'emitElementAction'].includes(String(type)) && (
        <SettersFields
          key={node.id}
          type={String(type)}
          properties={properties}
          onChange={onChange}
        />
      )}
      {['visibleElement', 'openModalDrawer', 'closeModalDrawer'].includes(String(type)) && (
        <ElementFields node={node} onChange={onChange} />
      )}{' '}
      {type === 'navigatePage' && (
        <>
          <FieldLabel>项目页面</FieldLabel>
          <FlowSelect
            label='项目页面'
            value={String(properties.pageId ?? '')}
            options={(pageNavigation?.pages ?? []).map((page) => ({
              value: page.pageId,
              label: page.name,
            }))}
            onChange={(pageId) => onChange({ pageId })}
          />
          {!pageNavigation && (
            <p className='text-xs text-muted-foreground'>当前项目未提供页面路由上下文。</p>
          )}
        </>
      )}
      {type === 'interfaceRequest' && <RequestFields node={node} onChange={onChange} />}{' '}
      {type === 'customJS' && (
        <HyperInput
          label='自定义 JS'
          showTypes={['function']}
          value={properties.value}
          onChange={(value) => onChange({ value })}
        />
      )}
      {definition?.executable === false && (
        <p
          role='status'
          className='rounded-md border border-border bg-muted/30 p-2 text-xs text-muted-foreground'
        >
          当前节点仅保存配置，不参与执行。
        </p>
      )}
      {type === 'condition' && (
        <>
          <HyperInput
            label='条件判断'
            showTypes={['expression', 'function']}
            value={properties.judgment ?? true}
            onChange={(judgment) => onChange({ judgment })}
          />
          <p className='text-xs text-muted-foreground'>
            右上锚点为“真”，右下锚点为“假”。拖动锚点连接对应分支，每个分支只能连接一个节点。
          </p>
        </>
      )}
      {!definition && (
        <p role='alert' className='text-xs text-danger'>
          当前节点类型不受支持，请检查 Schema 配置。
        </p>
      )}
    </div>
  );
};
