import { Button, FieldLabel } from '@origamix/ui';
import type { ProjectApiOperation, ApiRequestReference, HyperValue } from '@origamix/shared';
import { asRecord } from './hyper-value-utils';
import { useFlowEditorSession } from '../flow-editor-context';
import { HyperInput } from './hyper-value-input';

const groups = {
  path: 'pathParams',
  query: 'queryParams',
  header: 'headers',
  body: 'bodyFields',
} as const;

export const ProjectRequestFields = ({
  op,
  reference,
  onChange,
}: {
  op: ProjectApiOperation;
  reference: ApiRequestReference;
  onChange: (patch: Record<string, unknown>) => void;
}) => {
  const { application } = useFlowEditorSession();
  const schema = asRecord(op.requestSchema?.properties);
  const fields = Object.keys(asRecord(asRecord(schema.body).properties));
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
        const spec = asRecord(schema[group]);
        const properties = asRecord(spec.properties);
        const keys = new Set([...Object.keys(properties), ...Object.keys(reference[key] ?? {})]);
        if (group === 'path')
          for (const match of op.path.matchAll(/[{]([^{}]+)[}]/g)) keys.add(match[1]!);
        if (group === 'body' && (op.method === 'GET' || reference.bodyParams)) return null;
        return [...keys].map((name) => {
          const required =
            group === 'path' || (Array.isArray(spec.required) && spec.required.includes(name));
          const label =
            group +
            '.' +
            name +
            (required ? ' *' : '') +
            ' · ' +
            String(asRecord(properties[name]).type ?? '未声明');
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
      {op.method !== 'GET' && (
        <>
          <FieldLabel>
            JSON 请求体{' '}
            {op.requestSchema?.required instanceof Array &&
            op.requestSchema.required.includes('body')
              ? '*'
              : ''}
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
