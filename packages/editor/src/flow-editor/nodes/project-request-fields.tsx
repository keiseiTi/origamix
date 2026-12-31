import { Button, FieldLabel } from '@origamix/ui';
import type { ApiRequestReference, HyperValue } from '@origamix/shared';
import { FlowSelect } from '../flow-select';
import { inputFields, groups, type Operation } from './request-bindings';
import { useFlowEditorSession } from '../flow-editor-context';
import { HyperInput } from './hyper-value-input';

export const ProjectRequestFields = ({
  op,
  reference,
  onChange,
}: {
  op: Operation;
  reference: ApiRequestReference;
  onChange: (patch: Record<string, unknown>) => void;
}) => {
  const { application } = useFlowEditorSession();
  const { body, fields, groups: inputs } = inputFields(op, reference.mediaType);
  const raw = op.parameters.find((p) => p.in === 'querystring');
  return (
    <>
      <p className='break-all rounded-md bg-muted p-2 font-mono text-xs'>
        {op.method} {op.path}
      </p>
      <p className='text-xs text-muted-foreground'>
        * 必填。未绑定的字段不发送。请勿在页面中保存凭证。
      </p>
      {(Object.keys(groups) as (keyof typeof groups)[]).map((group) => {
        const key = groups[group];
        if (group === 'body' && reference.bodyParams) return null;
        return inputs[group].map(({ name, type, required }) => {
          const label = group + '.' + name + (required ? ' *' : '') + ' · ' + type;
          const entries = reference[key] ?? {};
          const value = Object.hasOwn(entries, name) ? entries[name] : undefined;
          const change = (value?: HyperValue) => {
            const next = { ...entries };
            if (value) next[name] = value;
            else delete next[name];
            onChange({ [key]: Object.keys(next).length ? next : undefined });
          };
          return (
            <div className='space-y-1' key={key + ':' + name}>
              <HyperInput label={label} value={value} onChange={change} />
              {value && (
                <Button size='sm' variant='ghost' onClick={() => change()}>
                  取消绑定
                </Button>
              )}
            </div>
          );
        });
      })}
      {raw && (
        <HyperInput
          label={'整段查询串' + (raw.required ? ' *' : '')}
          value={reference.queryString}
          onChange={(queryString) => onChange({ queryString })}
        />
      )}
      {op.bodies.length > 1 && (
        <FlowSelect
          label='请求体格式'
          value={reference.mediaType ?? ''}
          options={[
            { value: '', label: '请选择请求体格式' },
            ...op.bodies.map((b) => ({ value: b.mediaType, label: b.mediaType })),
          ]}
          onChange={(mediaType) => onChange({ mediaType: mediaType || undefined })}
        />
      )}
      {body && (
        <>
          <FieldLabel>
            {body.mediaType} 请求体 {body.required ? '*' : ''}
          </FieldLabel>
          {reference.bodyParams ? (
            <>
              <HyperInput
                label='整体绑定'
                value={reference.bodyParams}
                onChange={(bodyParams) => onChange({ bodyParams })}
              />
              <Button variant='ghost' onClick={() => onChange({ bodyParams: undefined })}>
                {fields.length ? '按字段配置' : '取消绑定'}
              </Button>
            </>
          ) : (
            <Button
              variant='outline'
              disabled={!!reference.bodyFields}
              onClick={() =>
                onChange({
                  bodyParams: { type: 'contextValue', value: application ? '' : 'event.payload' },
                })
              }
            >
              绑定整个请求体
            </Button>
          )}
        </>
      )}
      <p className='text-xs text-muted-foreground'>
        后续节点可在上下文中选择响应字段。失败时请用 ok 分支处理。
      </p>
    </>
  );
};
