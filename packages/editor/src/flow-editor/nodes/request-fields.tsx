import { useProjectApi } from '../api-context';
import type { ApiRequestReference } from '@origamix/shared';
import { ProjectRequestFields } from './project-request-fields';
import { ApiContractFields } from './api-contract-fields';
import type LogicFlow from '@logicflow/core';
import { FieldLabel } from '@origamix/ui';
import { FlowSelect } from '../flow-select';
import { getNodePropertyChoices } from './node-catalog';
import { HyperInput } from './hyper-value-input';

type Fields = { node: LogicFlow.NodeData; onChange: (patch: Record<string, unknown>) => void };
export const RequestFields = ({ node, onChange }: Fields) => {
  const properties = node.properties ?? {};
  const api = useProjectApi();
  const op = api?.operations.find((o) => o.apiId === properties.apiId);
  return (
    <>
      <FieldLabel>请求来源</FieldLabel>
      <FlowSelect
        label='请求来源'
        value={String(properties.apiId ?? '@custom')}
        options={[
          { value: '@custom', label: '自定义 HTTP 请求' },
          ...(api?.operations ?? []).map((o) => ({
            value: o.apiId,
            label:
              api?.services.find((s) => s.serviceId === o.serviceId)?.name +
              ' · ' +
              o.name +
              ' · ' +
              o.method,
          })),
        ]}
        onChange={(value) => {
          if (value !== (properties.apiId ?? '@custom'))
            onChange({ apiId: value === '@custom' ? undefined : value });
        }}
      />
      {!api?.operations.length && (
        <p className='text-xs text-muted-foreground'>可在项目 API 中心添加接口。</p>
      )}
      <ApiContractFields
        key={node.id + JSON.stringify(properties.apiContract)}
        properties={properties}
        onChange={onChange}
      />
      {properties.apiId ? (
        op ? (
          <ProjectRequestFields
            op={op}
            reference={properties as ApiRequestReference}
            onChange={onChange}
          />
        ) : (
          <p role='alert'>接口未加载或已移除，请重新选择。</p>
        )
      ) : (
        <>
          <FieldLabel>业务 Cookie</FieldLabel>
          <FlowSelect
            label='业务 Cookie'
            value={String(properties.credentials ?? 'inherit')}
            options={[
              { value: 'inherit', label: '继承应用设置' },
              { value: 'omit', label: '不携带' },
              { value: 'same-origin', label: '同源携带' },
              { value: 'include', label: '允许跨域携带' },
            ]}
            onChange={(credentials) =>
              onChange({ credentials: credentials === 'inherit' ? undefined : credentials })
            }
          />
          <p className='text-xs text-muted-foreground'>
            跨域 Cookie 需接口允许当前来源与凭据。应用只对 BaseURL 范围内的请求携带凭据。
          </p>

          <HyperInput
            label='请求 URL'
            showTypes={['string', 'expression', 'function']}
            value={properties.url ?? ''}
            onChange={(url) => onChange({ url })}
          />
          <FieldLabel>请求方法</FieldLabel>
          <FlowSelect
            label='请求方法'
            value={String(properties.method ?? 'get')}
            options={getNodePropertyChoices('interfaceRequest', 'method').map((method) => ({
              value: method,
              label: method.toUpperCase(),
            }))}
            onChange={(method) => onChange({ method })}
          />
          <HyperInput
            label='请求头参数'
            showTypes={['function']}
            value={properties.headers ?? {}}
            onChange={(headers) => onChange({ headers })}
          />
          <HyperInput
            label='查询参数'
            showTypes={['function']}
            value={properties.queryParams ?? {}}
            onChange={(queryParams) => onChange({ queryParams })}
          />
          <HyperInput
            label='请求体参数'
            showTypes={['function']}
            value={properties.bodyParams}
            onChange={(bodyParams) => onChange({ bodyParams })}
          />
          <p className='text-xs text-muted-foreground'>
            返回值包含 ok、status、data 和
            error，后续节点可通过上下文选择节点结果。请求不携带工作台凭据。
          </p>
        </>
      )}
    </>
  );
};
