import { useState } from 'react';
import { Button, Input, Textarea, FieldLabel } from '@origamix/ui';
import { getFlowNodeManifest, isFlowNodeProps } from '@origamix/shared';
import { FlowSelect } from '../flow-select';
import { useFlowEditorSession } from '../flow-editor-context';
import { importOperations, type Source, type Contract } from './api-contract';

export const ApiContractFields = ({
  properties,
  onChange,
}: {
  properties: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
}) => {
  const { schema } = useFlowEditorSession();
  const stored = properties.apiContract as Contract | null | undefined;
  const [name, setName] = useState(stored?.name ?? '');
  const [response, setResponse] = useState<string>(stored?.response ?? 'any');
  const [required, setRequired] = useState(stored?.required.join(', ') ?? '');
  const [mock, setMock] = useState(stored?.mockJson ?? '');
  const [spec, setSpec] = useState('');
  const [sources, setSources] = useState<Source[]>([]);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Source>();
  const available = Object.values(schema.flows).flatMap((flow) =>
    Object.values(flow.nodes).flatMap(({ type, props }) =>
      type === 'interfaceRequest' &&
      isFlowNodeProps('interfaceRequest', props) &&
      props.apiContract &&
      props.url.type === 'string'
        ? [{ contract: props.apiContract, method: props.method, url: props.url.value }]
        : [],
    ),
  );
  const choose = (source: Source) => {
    setSelected(source);
    setName(source.contract.name);
    setResponse(source.contract.response);
    setRequired(source.contract.required.join(', '));
    setMock(source.contract.mockJson ?? '');
    setError('');
  };
  const apply = () => {
    const keys = [
      ...new Set(
        required
          .split(/[,，]/)
          .map((x) => x.trim())
          .filter(Boolean),
      ),
    ];
    if (
      !name.trim() ||
      name.trim().length > 100 ||
      keys.length > 64 ||
      keys.some((k) => k.length > 128)
    )
      return setError('请填写名称（最多 100 字），必填字段最多 64 个，每个不超过 128 字。');
    if (mock.trim()) {
      try {
        const sample: unknown = JSON.parse(mock);
        const row = (value: unknown) =>
          !!value &&
          typeof value === 'object' &&
          !Array.isArray(value) &&
          keys.every((k) => Object.hasOwn(value, k));
        if (
          response === 'array'
            ? !Array.isArray(sample) || (keys.length && !sample.every(row))
            : (response === 'object' || keys.length) && !row(sample)
        )
          return setError('模拟响应与契约不符');
      } catch {
        return setError('模拟响应必须是有效的 JSON');
      }
    }
    onChange({
      apiContract: {
        name: name.trim(),
        response,
        required: keys,
        ...(mock.trim() ? { mockJson: mock.trim() } : {}),
      },
      ...(selected
        ? {
            ...structuredClone(getFlowNodeManifest('interfaceRequest')!.defaultProps),
            url: { type: 'string', value: selected.url },
            method: selected.method,
            credentials: 'omit',
          }
        : {}),
    });
    setError('');
    setSelected(undefined);
  };
  return (
    <details className='rounded-md border border-border p-2 text-xs'>
      <summary className='cursor-pointer break-all font-medium focus-visible:outline-primary'>
        数据源与契约 · {stored?.name ?? '未设置'} {stored?.mockJson ? '（模拟）' : ''}
      </summary>
      <div className='mt-3 space-y-2'>
        <p>
          复用本页固定地址或导入 OpenAPI 3 JSON。只读取首个服务地址、固定路径、方法和首个成功 JSON
          响应的类型及必填字段，不导入凭据。
        </p>
        <Textarea
          aria-label='OpenAPI JSON'
          placeholder='粘贴 OpenAPI 3 JSON'
          value={spec}
          onChange={(e) => setSpec(e.target.value)}
        />
        <Button
          size='sm'
          variant='outline'
          disabled={!spec.trim()}
          onClick={() => {
            try {
              setSources(importOperations(spec));
              setError('');
              setSpec('');
            } catch (e) {
              setSources([]);
              setError(e instanceof SyntaxError ? 'JSON 格式错误' : (e as Error).message);
            }
          }}
        >
          读取接口
        </Button>

        {(
          [
            ['导入的接口', sources],
            ['本页数据源', available],
          ] as const
        ).map(
          ([label, items]) =>
            items.length > 0 && (
              <FlowSelect
                key={label}
                label={label}
                value=''
                options={items.map((item, i) => ({
                  value: String(i),
                  label: item.contract.name + ' · ' + item.method.toUpperCase() + ' ' + item.url,
                }))}
                onChange={(i) => choose(items[Number(i)]!)}
              />
            ),
        )}
        {selected && (
          <div className='break-all'>
            应用后将替换地址和方法，重置请求头、查询与正文参数，并关闭 Cookie。
            {selected.method.toUpperCase()} {selected.url}
            <Button size='sm' variant='ghost' onClick={() => setSelected(undefined)}>
              保留原地址
            </Button>
          </div>
        )}
        <FieldLabel>数据源名称</FieldLabel>
        <Input aria-label='数据源名称' value={name} onChange={(e) => setName(e.target.value)} />
        <FieldLabel>响应类型</FieldLabel>
        <FlowSelect
          label='响应类型'
          value={response}
          options={[
            { value: 'any', label: '不限' },
            { value: 'object', label: '对象' },
            { value: 'array', label: '数组' },
          ]}
          onChange={setResponse}
        />
        <Input
          aria-label='必填字段'
          placeholder='必填字段，逗号分隔'
          value={required}
          onChange={(e) => setRequired(e.target.value)}
        />
        <p>数组按每条记录检查。填写模拟 JSON 后不发送请求。仅使用虚构数据，清空后恢复真实请求。</p>
        <Textarea
          aria-label='模拟响应 JSON'
          maxLength={32768}
          value={mock}
          onChange={(e) => setMock(e.target.value)}
        />
        {error && (
          <p role='alert' className='text-destructive'>
            {error}
          </p>
        )}
        <Button size='sm' onClick={apply}>
          应用契约
        </Button>
        {stored && (
          <Button
            size='sm'
            variant='outline'
            onClick={() => {
              onChange({ apiContract: null });
              setSelected(undefined);
              setName('');
              setMock('');
              setResponse('any');
              setRequired('');
              setError('');
            }}
          >
            移除契约
          </Button>
        )}
      </div>
    </details>
  );
};
