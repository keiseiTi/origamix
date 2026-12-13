import type { FlowNodeProps } from '@origamix/shared';

export type Contract = NonNullable<FlowNodeProps<'interfaceRequest'>['apiContract']>;
export type Source = { url: string; method: string; contract: Contract };
const record = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const methods = ['get', 'post', 'put', 'patch', 'delete'];

// Consume only literal metadata. Never fetch a spec, follow external references or import headers.
export const importOperations = (text: string): Source[] => {
  if (text.length > 1_000_000) throw new Error('请使用不超过 100 万字符的 JSON');
  const doc = record(JSON.parse(text));
  if (typeof doc.openapi !== 'string' || !doc.openapi.startsWith('3.'))
    throw new Error('需要 OpenAPI 3.x JSON');
  const base = Array.isArray(doc.servers) ? record(doc.servers[0]).url : undefined;
  if (typeof base !== 'string' || !/^https?:\/\//i.test(base) || /[{}?#]/.test(base))
    throw new Error('请在 servers[0].url 提供完整的 HTTP(S) 基础地址');
  const server = new URL(base);
  if (server.username || server.password) throw new Error('基础地址不能包含凭据');
  const resolve = (value: unknown) => {
    const schema = record(value);
    const ref = schema.$ref;
    if (ref === undefined) return schema;
    if (typeof ref !== 'string' || !/^#\/components\/schemas\/[a-zA-Z0-9_.-]+$/.test(ref))
      throw new Error('仅支持本地 schemas 引用');
    const key = ref.slice('#/components/schemas/'.length);
    const models = record(record(doc.components).schemas);
    if (!Object.hasOwn(models, key)) throw new Error('找不到引用的响应模型');
    return record(models[key]);
  };
  const results: Source[] = [];
  for (const [path, entry] of Object.entries(record(doc.paths))) {
    if (!path.startsWith('/') || /[{}?#\\]/.test(path) || path.split('/').includes('..')) continue;
    for (const [method, value] of Object.entries(record(entry))) {
      if (!methods.includes(method)) continue;
      const op = record(value);
      const responses = record(op.responses);
      const ok = Object.keys(responses).find((code) => /^2[0-9]{2}$/.test(code));
      const json = record(record(record(ok && responses[ok]).content)['application/json']);
      const schema = resolve(json.schema);
      const response =
        schema.type === 'array'
          ? 'array'
          : schema.type === 'object' || schema.properties
            ? 'object'
            : 'any';
      const fields = (response === 'array' ? resolve(schema.items) : schema).required;
      const required = Array.isArray(fields)
        ? fields.filter((f): f is string => typeof f === 'string')
        : [];
      const name =
        typeof op.operationId === 'string' && op.operationId.trim()
          ? op.operationId
          : method.toUpperCase() + ' ' + path;
      results.push({
        url: base.replace(/\/$/, '') + path,
        method,
        contract: { name, response, required },
      });
      if (results.length > 300) throw new Error('请将接口数量控制在 300 个以内');
    }
  }
  if (!results.length) throw new Error('未找到可用的固定路径接口');
  return results;
};
