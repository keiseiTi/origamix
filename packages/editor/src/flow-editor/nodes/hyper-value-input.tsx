import type { HyperValue } from '@origamix/shared';
import { FieldLabel, Input, Textarea } from '@origamix/ui';
import { FlowSelect } from '../flow-select';
import { asRecord } from './hyper-value-utils';
import { FunctionInput } from './function-input';
import { useFlowEditorSession } from '../flow-editor-context';
import { useContextOptions } from './context-options';

const types = [
  ['string', '字符串'],
  ['number', '数字'],
  ['boolean', '布尔值'],
  ['null', '空值'],
  ['contextValue', '上下文'],
  ['expression', '表达式'],
  ['function', '函数'],
] as const;

const initial = (type: HyperValue['type']): HyperValue => {
  switch (type) {
    case 'string':
    case 'contextValue':
    case 'expression':
      return { type, value: '' };
    case 'number':
      return { type, value: 0 };
    case 'boolean':
      return { type, value: true };
    case 'null':
      return { type, value: null };
    case 'function':
      return { type, value: { params: [], body: '' } };
  }
};

export const HyperInput = ({
  label,
  value,
  onChange,
  showTypes,
}: {
  label: string;
  value: unknown;
  onChange: (value: HyperValue) => void;
  showTypes?: readonly HyperValue['type'][];
}): React.JSX.Element => {
  const session = useFlowEditorSession();
  const { application } = session;
  const data = asRecord(value);
  const type = String(data.type ?? showTypes?.[0] ?? 'string') as HyperValue['type'];
  const options = useContextOptions(session, type === 'contextValue');
  return (
    <div className='space-y-2'>
      <FieldLabel>{label}</FieldLabel>
      {showTypes?.length !== 1 && (
        <FlowSelect
          label={`${label}类型`}
          value={type}
          options={types
            .filter(([key]) => !showTypes || showTypes.includes(key))
            .map(([value, label]) => ({ value, label }))}
          onChange={(next) => onChange(initial(next as HyperValue['type']))}
        />
      )}
      {type === 'string' && (
        <Input
          aria-label={label}
          value={String(data.value ?? '')}
          onChange={(event) => onChange({ type, value: event.target.value })}
        />
      )}
      {type === 'number' && (
        <Input
          aria-label={label}
          type='number'
          value={Number(data.value ?? 0)}
          onChange={(event) => {
            const number = event.target.valueAsNumber;
            if (Number.isFinite(number)) onChange({ type, value: number });
          }}
        />
      )}
      {type === 'boolean' && (
        <FlowSelect
          label={label}
          value={String(data.value)}
          options={[
            { value: 'true', label: '是' },
            { value: 'false', label: '否' },
          ]}
          onChange={(value) => onChange({ type, value: value === 'true' })}
        />
      )}
      {type === 'null' && <p className='text-xs text-muted-foreground'>null</p>}
      {type === 'contextValue' && (
        <>
          <FlowSelect
            label={`${label}上下文`}
            value={String(data.value ?? '')}
            options={options.filter((item) => !item.value.startsWith('method.'))}
            onChange={(value) => onChange({ type, value })}
          />
          <Input
            aria-label={`${label}上下文路径`}
            placeholder={
              application
                ? 'app.变量 / result.节点ID.data'
                : 'state.元素ID.业务属性 / event.payload / app.变量 / global.变量 / result.节点ID.data'
            }
            value={String(data.value ?? '')}
            onChange={(event) => onChange({ type, value: event.target.value })}
          />
        </>
      )}
      {type === 'expression' && (
        <Textarea
          aria-label={`${label}表达式`}
          className='min-h-24 font-mono text-xs'
          value={String(data.value ?? '')}
          onChange={(event) => onChange({ type, value: event.target.value })}
          placeholder='例如：({ page: 1, size: 20 })'
        />
      )}
      {type === 'function' && <FunctionInput label={label} data={data} onChange={onChange} />}
    </div>
  );
};
