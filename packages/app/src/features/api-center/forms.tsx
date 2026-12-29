import { useState } from 'react';
import { Button, Input, Textarea } from '@origamix/ui';
import { isApiSchema, type ProjectApiDocument, type ProjectApiOperation } from '@origamix/shared';
import { newId } from './changes';

export const selectStyle =
  'h-8 min-w-0 max-w-full rounded-lg border border-input bg-background px-2 text-sm focus-visible:outline-primary';
export type EditProps = {
  doc: ProjectApiDocument;
  review: (doc: ProjectApiDocument) => void;
  error: (message: string) => void;
};

export const ServiceForm = ({ doc, review }: EditProps) => {
  const [draft, set] = useState(doc);
  const { services, environments } = draft;
  const [policies, setPolicies] = useState<Record<string, string>>({});
  const [invalid, setInvalid] = useState('');

  const submit = () => {
    try {
      const next = services.map((s) => {
        if (!Object.hasOwn(policies, s.serviceId)) return s;
        const text = policies[s.serviceId]!.trim();
        return { ...s, responsePolicy: text ? JSON.parse(text) : undefined };
      });
      setInvalid('');
      review({ ...draft, services: next });
    } catch {
      setInvalid('响应策略需要填写 JSON 对象或留空');
    }
  };
  const update = (item: ProjectApiDocument['services'][number]) =>
    set({ ...draft, services: services.map((s) => (s.serviceId === item.serviceId ? item : s)) });

  return (
    <div className='space-y-5'>
      <section className='space-y-2'>
        <div className='flex items-center justify-between'>
          <h3 className='font-medium'>共享环境</h3>
          <Button
            variant='outline'
            onClick={() =>
              set({
                ...draft,
                environments: [...environments, { environmentId: newId('env'), name: '' }],
              })
            }
          >
            添加环境
          </Button>
        </div>
        {!environments.length && (
          <p className='text-muted-foreground'>添加开发、测试等环境，再为服务分别填写地址。</p>
        )}
        {environments.map((env, i) => (
          <div className='flex gap-2' key={env.environmentId}>
            <Input
              aria-label={'环境名称 ' + (i + 1)}
              placeholder='环境名称'
              value={env.name}
              onChange={(e) =>
                set({
                  ...draft,
                  environments: environments.map((v) =>
                    v === env ? { ...env, name: e.target.value } : v,
                  ),
                })
              }
            />
            <code className='self-center text-xs'>{env.environmentId}</code>
            <Button
              variant='ghost'
              onClick={() =>
                set({
                  ...draft,
                  environments: environments.filter((v) => v !== env),
                  services: services.map((s) => ({
                    ...s,
                    endpoints: s.endpoints.filter((v) => v.environmentId !== env.environmentId),
                  })),
                })
              }
            >
              移除环境
            </Button>
          </div>
        ))}
      </section>
      <section className='space-y-3'>
        <div className='flex items-center justify-between'>
          <h3 className='font-medium'>服务与基址</h3>
          <Button
            variant='outline'
            onClick={() =>
              set({
                ...draft,
                services: [...services, { serviceId: newId('svc'), name: '', endpoints: [] }],
              })
            }
          >
            添加服务
          </Button>
        </div>
        {services.map((s, i) => {
          const used = doc.operations.some((o) => o.serviceId === s.serviceId);
          return (
            <div key={s.serviceId} className='space-y-3 rounded-lg border p-3'>
              <div className='flex gap-2'>
                <Input
                  aria-label={'服务名称 ' + (i + 1)}
                  placeholder='服务名称'
                  value={s.name}
                  onChange={(e) => update({ ...s, name: e.target.value })}
                />
                <Button
                  disabled={used}
                  variant='ghost'
                  onClick={() => set({ ...draft, services: services.filter((v) => v !== s) })}
                >
                  {used ? '需先移除接口' : '移除服务'}
                </Button>
              </div>
              <label className='flex items-center gap-2'>
                业务认证
                <select
                  className={selectStyle}
                  value={s.auth ?? 'none'}
                  onChange={(e) =>
                    update({ ...s, auth: e.target.value === 'inherit' ? 'inherit' : 'none' })
                  }
                >
                  <option value='none'>不携带凭证</option>
                  <option value='inherit'>信任服务并继承应用认证</option>
                </select>
              </label>
              <label className='block text-xs text-muted-foreground'>
                响应策略（可选，留空返回原始响应）
                <Textarea
                  className='mt-1 font-mono text-xs'
                  placeholder='{"successPath":"code","successValues":[200],"dataPath":"data","messagePath":"message"}'
                  value={policies[s.serviceId] ?? JSON.stringify(s.responsePolicy, null, 2) ?? ''}
                  onChange={(e) => setPolicies({ ...policies, [s.serviceId]: e.target.value })}
                />
              </label>
              {environments.map(({ name, environmentId }) => (
                <label className='grid grid-cols-[25%_1fr] items-center gap-2' key={environmentId}>
                  <span className='truncate'>{name || '未命名环境'}</span>
                  <Input
                    placeholder='/api 或 https://example.com'
                    value={
                      s.endpoints.find((v) => v.environmentId === environmentId)?.baseUrl ?? ''
                    }
                    onChange={(e) => {
                      const baseUrl = e.target.value;
                      const endpoints = s.endpoints.filter(
                        (v) => v.environmentId !== environmentId,
                      );
                      if (baseUrl) endpoints.push({ environmentId, baseUrl });
                      update({ ...s, endpoints });
                    }}
                  />
                </label>
              ))}
            </div>
          );
        })}
      </section>
      {invalid && <p role='alert'>{invalid}</p>}
      <Button onClick={submit}>核对变更</Button>
    </div>
  );
};

const schemaValue = (text: string) => {
  if (!text.trim()) return;
  const value: unknown = JSON.parse(text);
  if (!isApiSchema(value)) throw new Error('结构无效');
  return value;
};
export const OperationForm = ({
  doc,
  operation,
  serviceId,
  review,
  error,
  editable,
}: EditProps & { operation?: ProjectApiOperation; serviceId: string; editable: boolean }) => {
  const [draft, set] = useState<ProjectApiOperation>(
    () =>
      operation ?? { serviceId, apiId: newId('api'), tags: [], name: '', path: '/', method: 'GET' },
  );
  const [tags, setTags] = useState(draft.tags.join(', '));
  const [request, setRequest] = useState(JSON.stringify(draft.requestSchema, null, 2) ?? '');
  const [response, setResponse] = useState(JSON.stringify(draft.responseSchema, null, 2) ?? '');
  const save = () => {
    try {
      const updated = {
        ...draft,
        name: draft.name.trim(),
        path: draft.path.trim(),
        tags: [
          ...new Set(
            tags
              .split(/[,，]/)
              .map((t) => t.trim())
              .filter(Boolean),
          ),
        ],
        requestSchema: schemaValue(request),
        responseSchema: schemaValue(response),
      };
      review({
        ...doc,
        operations: operation
          ? doc.operations.map((o) => (o === operation ? updated : o))
          : [...doc.operations, updated],
      });
    } catch {
      error('请检查请求和响应 Schema，使用内联 JSON Schema 对象或留空');
    }
  };
  return (
    <div className='space-y-4'>
      <fieldset disabled={!editable} className='grid min-w-0 gap-4 sm:grid-cols-2'>
        <label>
          接口名称
          <Input value={draft.name} onChange={(e) => set({ ...draft, name: e.target.value })} />
        </label>
        <label>
          标签
          <Input placeholder='以逗号分隔' value={tags} onChange={(e) => setTags(e.target.value)} />
        </label>
        <label>
          请求方法
          <select
            className={selectStyle + ' block w-full'}
            value={draft.method}
            onChange={(e) =>
              set({ ...draft, method: e.target.value as ProjectApiOperation['method'] })
            }
          >
            {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label>
          路径
          <Input
            placeholder='/patients/{id}'
            value={draft.path}
            onChange={(e) => set({ ...draft, path: e.target.value })}
          />
        </label>
        <label>
          请求 Schema
          <Textarea
            className='h-56 font-mono text-xs'
            value={request}
            onChange={(e) => setRequest(e.target.value)}
            placeholder='{"type":"object","properties":{"body":{"type":"string"}}}'
          />
        </label>
        <label>
          成功响应 Schema
          <Textarea
            className='h-56 font-mono text-xs'
            value={response}
            onChange={(e) => setResponse(e.target.value)}
            placeholder='{"type":"object","properties":{"id":{"type":"integer"}}}'
          />
        </label>
      </fieldset>
      <p className='break-all text-xs text-muted-foreground'>
        请求按 path、query、header、body 分组。{operation && ' ID · ' + operation.apiId}
        {draft.source && ' · ' + draft.source}
        {draft.operationId && ' / ' + draft.operationId}
      </p>
      {editable && (
        <div className='flex justify-between'>
          <Button onClick={save}>核对变更</Button>
          {operation && (
            <Button
              variant='destructive'
              onClick={() =>
                review({ ...doc, operations: doc.operations.filter((o) => o !== operation) })
              }
            >
              移除接口
            </Button>
          )}
        </div>
      )}
    </div>
  );
};
