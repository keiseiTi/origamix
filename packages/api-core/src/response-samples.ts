import type { ApiScenario } from '@origamix/shared';
import { collectDependencies, expansionBudget } from './dependencies.ts';
import { inspectApiDocument, object, isObject, list, type JsonObject } from './document.ts';
import { fieldType } from './fields.ts';

type Outcome = ApiScenario['outcome'];
type ResponseSample = Extract<Outcome, { kind: 'response' }>;
type Resolve = (value: unknown) => JsonObject;

const synthetic = (schema: JsonObject, resolve: Resolve, depth = 0): unknown => {
  if (depth > 8) throw new Error('模型层级过深，请手动填写');
  if (schema.const !== undefined) return schema.const;
  if (list(schema.enum).length) return list(schema.enum)[0];
  switch (fieldType(schema)) {
    case 'object': {
      const fields = Object.entries(object(schema.properties)).map(([key, value]) => [
        key,
        /token$/i.test(key) ? 'synthetic-token' : synthetic(resolve(value), resolve, depth + 1),
      ]);
      return Object.assign(
        Object.fromEntries(fields),
        ...list(schema.allOf).map((item) => synthetic(resolve(item), resolve, depth + 1)),
      );
    }
    case 'array':
      return [synthetic(resolve(schema.items), resolve, depth + 1)];
    case 'number':
    case 'integer':
      return typeof schema.minimum === 'number' ? schema.minimum : 0;
    case 'boolean':
      return true;
    case 'null':
      return null;
    default:
      return '样例';
  }
};

const validate = (
  value: unknown,
  schema: JsonObject,
  resolve: Resolve,
  path = '$',
  depth = 0,
): void => {
  if (depth > 24) throw new Error('响应层级过深');
  if (value === null && (schema.nullable === true || list(schema.type).includes('null'))) return;
  for (const part of list(schema.allOf)) validate(value, resolve(part), resolve, path, depth + 1);
  const type = fieldType(schema);
  if (Array.isArray(schema.enum) && !schema.enum.includes(value))
    throw new Error(path + ' 不在枚举范围内');
  if (schema.const !== undefined && schema.const !== value) throw new Error(path + ' 不符合固定值');
  if (type === 'unknown') return;
  if (type === 'object' && isObject(value)) {
    for (const key of list(schema.required))
      if (typeof key === 'string' && !Object.hasOwn(value, key))
        throw new Error(path + ' 缺少 ' + key);
    const fields = object(schema.properties);
    for (const [key, item] of Object.entries(value)) {
      if (Object.hasOwn(fields, key))
        validate(item, resolve(fields[key]), resolve, path + '.' + key, depth + 1);
      else if (schema.additionalProperties === false) throw new Error(path + ' 未声明 ' + key);
    }
    return;
  }
  if (type === 'array' && Array.isArray(value)) {
    value.forEach((item, index) =>
      validate(item, resolve(schema.items), resolve, path + '[' + index + ']', depth + 1),
    );
    return;
  }
  if (
    type === 'integer'
      ? Number.isInteger(value)
      : type === 'null'
        ? value === null
        : type !== 'object' && typeof value === type
  )
    return;
  throw new Error(path + ' 应为 ' + type);
};

// Use the same operation index and local reference budget as compilation.
export const responseSamples = (document: JsonObject, pointer: string) => {
  const op = inspectApiDocument(document).operations.get(pointer);
  if (!op) throw new Error('接口不存在');
  const { resolve, issues } = collectDependencies(document, op, expansionBudget());
  if (issues.length) throw new Error('响应引用无效');
  const responses = object(op.definition.responses);
  const branch = (status: number, mediaType?: string) => {
    const key = [String(status), Math.floor(status / 100) + 'XX', 'default'].find((k) =>
      Object.hasOwn(responses, k),
    );
    if (!key && status < 400) throw new Error('契约未声明此响应状态');
    const response = resolve(key && responses[key]);
    const content = object(response.content);
    const formats =
      document.swagger && response.schema
        ? list(op.definition.produces ?? document.produces).filter(
            (v): v is string => typeof v === 'string',
          )
        : Object.keys(content);
    const format = mediaType ?? formats[0];
    if (
      format &&
      (!formats.includes(format) ||
        !/^(application\/(?:[a-z0-9.+-]+\+)?json|text\/plain)$/i.test(format))
    )
      throw new Error('请选择契约声明的 JSON 或纯文本格式');
    const media = resolve(format && content[format]);
    const schema = resolve(media.schema ?? response.schema);
    const example =
      media.example ??
      resolve(Object.values(object(media.examples))[0]).value ??
      (format && object(response.examples)[format]) ??
      schema.example ??
      list(schema.examples)[0];
    return { format, schema, example };
  };
  const generate = (
    source: 'model' | 'example',
    status = 200,
    mediaType?: string,
  ): ResponseSample => {
    const { format, schema, example } = branch(status, mediaType);
    if (!format || [204, 205, 304].includes(status) || op.method === 'HEAD')
      return { kind: 'response', status };
    const value = source === 'model' ? synthetic(schema, resolve) : example;
    if (value === undefined) throw new Error('此响应没有可用的规范示例');
    const body = format === 'text/plain' ? String(value) : JSON.stringify(value);
    return { kind: 'response', status, mediaType: format, body };
  };
  const check = (outcome: Outcome) => {
    if (outcome.kind !== 'response') return;
    const { status, mediaType, body } = outcome;
    const { format, schema } = branch(status, mediaType);
    if (!format || [204, 205, 304].includes(status) || op.method === 'HEAD') {
      if (body !== undefined || mediaType) throw new Error('此响应不能包含正文');
      return;
    }
    if (!mediaType || body === undefined) throw new Error('请填写响应格式和正文');
    if (new TextEncoder().encode(body).length > 65536) throw new Error('响应正文不能超过 64 KiB');
    let value: unknown = body;
    if (format !== 'text/plain') {
      try {
        value = JSON.parse(body);
      } catch {
        throw new Error('响应正文不是有效 JSON');
      }
    }
    validate(value, schema, resolve);
  };
  return { generate, check };
};
