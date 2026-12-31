import type { ApiExecutionManifest } from '@origamix/shared';
import { resolveRequestURL } from './request';

type Operation = ApiExecutionManifest['operations'][number];
export interface ApiInput {
  path?: Record<string, unknown>;
  query?: Record<string, unknown>;
  queryString?: unknown;
  header?: Record<string, unknown>;
  body?: unknown;
  mediaType?: string;
}

const scalar = (value: unknown) => {
  if (typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value))
    return String(value);
  throw new Error('参数需要字符串、布尔值或有限数字');
};

const matchesType = (type: string, value: unknown) => {
  switch (type) {
    case 'unknown':
      return true;
    case 'integer':
      return Number.isInteger(value);
    case 'number':
      return Number.isFinite(value);
    case 'array':
      return Array.isArray(value);
    case 'null':
      return value === null;
    case 'object':
      return !!value && typeof value === 'object' && !Array.isArray(value);
    default:
      return typeof value === type;
  }
};

const validateBody = (fields: Operation['bodies'][number]['fields'], body: unknown) => {
  for (const field of fields ?? []) {
    const keys = field.path
      .slice(1)
      .split('/')
      .map((key) => key.replaceAll('~1', '/').replaceAll('~0', '~'));
    const name = keys.pop()!;
    let parent = body;
    for (const key of keys) {
      if (!parent || typeof parent !== 'object' || !Object.hasOwn(parent, key)) {
        parent = undefined;
        break;
      }
      parent = (parent as Record<string, unknown>)[key];
    }
    if (parent === undefined) continue;
    if (!parent || typeof parent !== 'object' || Array.isArray(parent))
      throw new Error('请求体需要对象');
    const value = Object.hasOwn(parent, name)
      ? (parent as Record<string, unknown>)[name]
      : undefined;
    if (value === undefined && field.required) throw new Error('缺少正文字段 ' + field.path);
    if (value !== undefined && !matchesType(field.type, value))
      throw new Error('正文类型不符 ' + field.path);
  }
};

const encodeBody = (op: Operation, input: ApiInput, headers: Headers): BodyInit | undefined => {
  if (input.body === undefined) {
    if (op.bodies.some((b) => b.required)) throw new Error('缺少请求体');
    return;
  }
  const spec = input.mediaType
    ? op.bodies.find((b) => b.mediaType === input.mediaType)
    : op.bodies.length === 1
      ? op.bodies[0]
      : undefined;
  if (!spec || ['GET', 'HEAD'].includes(op.method)) throw new Error('请求体格式未配置');
  validateBody(spec.fields, input.body);
  // The browser supplies the multipart boundary.
  if (spec.encoding !== 'multipart') headers.set('content-type', spec.mediaType);
  if (spec.encoding === 'json') return JSON.stringify(input.body);
  if (!input.body || typeof input.body !== 'object' || Array.isArray(input.body))
    throw new Error('表单需要对象');
  const form = spec.encoding === 'form' ? new URLSearchParams() : new FormData();
  for (const [name, value] of Object.entries(input.body)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item === undefined) continue;
      if (form instanceof FormData && item instanceof Blob) form.append(name, item);
      else form.append(name, scalar(item));
    }
  }
  return form;
};

export const encodeRequest = (op: Operation, input: ApiInput, base: URL, authHeader: string) => {
  for (const group of ['path', 'query', 'header'] as const) {
    for (const name of Object.keys(input[group] ?? {})) {
      if (!op.parameters.some((p) => p.in === group && p.name === name))
        throw new Error('未声明的参数 ' + name);
    }
  }
  if (input.queryString !== undefined && !op.parameters.some((p) => p.in === 'querystring'))
    throw new Error('该接口不接受整段查询串');
  const headers = new Headers();
  let path = op.path;
  const query = new URLSearchParams();
  let raw: string | undefined;
  for (const param of op.parameters) {
    const { name, type, in: location } = param;
    if (location === 'cookie') throw new Error('不能自行设置 Cookie');
    const group = location === 'querystring' ? undefined : input[location];
    const value =
      location === 'querystring'
        ? input.queryString
        : group && Object.hasOwn(group, name)
          ? group[name]
          : undefined;
    if (value === undefined) {
      if (param.required || location === 'path') throw new Error('缺少参数 ' + name);
      continue;
    }
    if (location === 'querystring') {
      if (typeof value !== 'string' || /[#\\\s]/.test(value) || value.startsWith('?'))
        throw new Error('查询串无效');
      raw = value;
      continue;
    }
    if (!matchesType(type, value)) throw new Error('参数类型不符 ' + name);
    const values = (Array.isArray(value) ? value : [value]).map(scalar);
    if (location === 'path') {
      if (!values.length || values.some((item) => !item.trim() || /^\.{1,2}$/.test(item)))
        throw new Error('路径参数无效');
      path = path.replaceAll('{' + name + '}', values.map(encodeURIComponent).join(','));
    } else if (location === 'header') {
      if (
        /^(cookie2?|authorization|content-type|proxy-.*|host|origin|referer|sec-.*)$/i.test(name) ||
        name.toLowerCase() === authHeader.toLowerCase()
      )
        throw new Error('请求头由应用管理');
      headers.set(name, values.join(','));
    } else if (param.explode === false) query.set(name, values.join(','));
    else for (const item of values) query.append(name, item);
  }
  if (/[{}]/.test(path)) throw new Error('路径参数不完整');
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  const url = resolveRequestURL(path, base);
  url.search = raw ?? query.toString();
  return { url, headers, body: encodeBody(op, input, headers) };
};
