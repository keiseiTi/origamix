import type { ApiExecutionManifest } from '@origamix/shared';
import type { Diagnostic } from './dependencies.ts';
import { child, list, object, type JsonObject, type Operation } from './document.ts';
import { fieldType } from './fields.ts';

type Parameter = ApiExecutionManifest['operations'][number]['parameters'][number];
const controlled =
  /^(authorization|proxy-.*|sec-.*|cookie|host|origin|referer|content-length|content-type|connection|transfer-encoding)$/i;

export const readParameters = (
  op: Operation,
  swagger: boolean,
  resolve: (value: unknown) => JsonObject,
  issues: Diagnostic[],
) => {
  const merged = new Map<string, Parameter>();
  let body: JsonObject | undefined;
  const read = (source: JsonObject, at: string) => {
    if (source.parameters !== undefined && !Array.isArray(source.parameters))
      issues.push({
        code: 'INVALID_PARAMETER',
        pointer: at + '/parameters',
        message: '参数列表必须是数组',
      });
    const seen = new Set<string>();
    for (const [index, item] of list(source.parameters).entries()) {
      const pointer = at + '/parameters/' + index;
      const param = resolve(item);
      const { name, in: location } = param;
      const reject = (message: string) =>
        issues.push({ code: 'INVALID_PARAMETER', pointer, message });
      if (swagger && location === 'body') {
        if (body) reject('只允许一个请求体');
        body = param;
        continue;
      }
      if (
        typeof name !== 'string' ||
        !/^[A-Za-z0-9_.-]{1,100}$/.test(name) ||
        (location !== 'path' &&
          location !== 'query' &&
          location !== 'header' &&
          location !== 'cookie' &&
          location !== 'querystring')
      ) {
        reject('参数名称或位置暂不支持');
        continue;
      }
      const key = location + ':' + (location === 'header' ? name.toLowerCase() : name);
      if (seen.has(key)) reject('同一层级的参数重复');
      seen.add(key);
      if (location === 'path' && (param.required !== true || !op.path.includes('{' + name + '}')))
        reject('路径参数必须必填且出现在路径中');
      if (location === 'cookie' || (location === 'header' && controlled.test(name)))
        reject('该参数由宿主管理');
      const schema = resolve(swagger ? param : param.schema);
      const parameter: Parameter = {
        in: location,
        name,
        required: param.required === true,
        type: fieldType(schema),
      };
      if (location === 'querystring') {
        const types = Object.keys(object(param.content));
        if (types.length !== 1 || types[0] !== 'application/x-www-form-urlencoded')
          reject('整段查询串需要表单编码');
      } else {
        const standard = location === 'query' || location === 'cookie' ? 'form' : 'simple';
        const style = typeof param.style === 'string' ? param.style : standard;
        parameter.style = style;
        parameter.explode = typeof param.explode === 'boolean' ? param.explode : style === 'form';
        if (
          style !== standard ||
          param.allowReserved ||
          param.content ||
          parameter.type === 'object' ||
          (swagger && parameter.type === 'array')
        )
          reject('暂不支持该参数序列化方式');
      }
      merged.set(key, parameter);
    }
  };
  read(op.pathItem, child('/paths', op.path));
  read(op.definition, op.pointer);
  const parameters = [...merged.values()];
  const reject = (message: string) =>
    issues.push({ code: 'INVALID_PARAMETER', pointer: op.pointer, message });
  for (const [, name] of op.path.matchAll(/\{([^}]+)\}/g))
    if (!merged.has('path:' + name)) reject('路径缺少对应参数');
  const raw = parameters.filter((p) => p.in === 'querystring');
  if (raw.length > 1 || (raw.length && parameters.some((p) => p.in === 'query')))
    reject('整段查询串与普通查询参数不能混用');
  return { parameters, body };
};
