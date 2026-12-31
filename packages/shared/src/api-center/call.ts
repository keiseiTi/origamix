import { Type, type Static } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
import { HyperValueSchema, FunctionValueSchema } from '../flow/hyper-value.ts';
import { flowPointer } from '../flow/pointer.ts';
import { ApiRequestReferenceSchema } from '../project/api-catalog.ts';
import { mediaType, type ApiBindingDescription } from './contracts.ts';

const strict = { additionalProperties: false } as const;
const title = Type.Optional(Type.String({ maxLength: 200 }));
const custom = Type.Object(
  {
    title,
    method: Type.Union(
      (['get', 'post', 'put', 'patch', 'delete', 'head', 'options'] as const).map((value) =>
        Type.Literal(value),
      ),
    ),
    url: Type.Union([
      Type.Object({ type: Type.Literal('string'), value: Type.String({ pattern: '\\S' }) }, strict),
      Type.Object(
        { type: Type.Literal('contextValue'), value: Type.String({ pattern: '\\S' }) },
        strict,
      ),
      Type.Object(
        { type: Type.Literal('expression'), value: Type.String({ pattern: '\\S' }) },
        strict,
      ),
      FunctionValueSchema,
    ]),
    credentials: Type.Optional(
      Type.Union([Type.Literal('omit'), Type.Literal('same-origin'), Type.Literal('include')]),
    ),
    headers: Type.Optional(FunctionValueSchema),
    queryParams: Type.Optional(FunctionValueSchema),
    bodyParams: Type.Optional(HyperValueSchema),
    mediaType: Type.Optional(mediaType),
  },
  strict,
);

// Shared by page and initialization flows. A node never stores a response or a scenario selector.
export const ApiCallSchema = Type.Union([
  Type.Object(
    {
      ...ApiRequestReferenceSchema.properties,
      title,
    },
    strict,
  ),
  custom,
]);
export type ApiCall = Static<typeof ApiCallSchema>;

const status = Type.Integer({ minimum: 100, maximum: 599 });
const failure = {
  ok: Type.Literal(false),
  error: Type.String({ minLength: 1 }),
  data: Type.Null(),
};
export const ApiCallResultSchema = Type.Union([
  Type.Object(
    {
      ok: Type.Literal(true),
      status: Type.Integer({ minimum: 200, maximum: 299 }),
      data: Type.Unknown(),
      error: Type.Null(),
    },
    strict,
  ),
  Type.Object(
    {
      ...failure,
      status,
      kind: Type.Union([Type.Literal('http'), Type.Literal('business'), Type.Literal('decode')]),
    },
    strict,
  ),
  Type.Object(
    {
      ...failure,
      status: Type.Literal(0),
      kind: Type.Union([
        Type.Literal('configuration'),
        Type.Literal('network'),
        Type.Literal('timeout'),
        Type.Literal('cancelled'),
      ]),
    },
    strict,
  ),
]);
export type ApiCallResult = Static<typeof ApiCallResultSchema>;

export type ApiCallLocation =
  { scope: 'page'; flowId: string; nodeId: string } | { scope: 'initialization'; nodeId: string };
export type ApiCallIssue = {
  code:
    | 'INVALID_CALL'
    | 'MISSING_OPERATION'
    | 'UNSUPPORTED_OPERATION'
    | 'MISSING_INPUT'
    | 'INVALID_MEDIA_TYPE';
  pointer: string;
  message: string;
};

// Structural preflight only. Evaluation and validation of dynamic values belong to Runtime.
export const apiCallIssue = (
  props: unknown,
  location: ApiCallLocation,
  bindings: ApiBindingDescription,
): ApiCallIssue | null => {
  const root =
    location.scope === 'page'
      ? '/flows/' + flowPointer(location.flowId)
      : '/application/onInit/flow';
  const issue = (code: ApiCallIssue['code'], message: string, suffix = ''): ApiCallIssue => ({
    code,
    message,
    pointer: root + '/nodes/' + flowPointer(location.nodeId) + '/props' + suffix,
  });
  if (!Check(ApiCallSchema, props)) return issue('INVALID_CALL', '接口节点格式无效');
  if (!('apiId' in props)) {
    if ((props.method === 'get' || props.method === 'head') && props.bodyParams)
      return issue('INVALID_CALL', 'GET 和 HEAD 不能携带请求体', '/bodyParams');
    return null;
  }
  if ((props.bodyParams && props.bodyFields) || (props.queryString && props.queryParams))
    return issue('INVALID_CALL', '整体绑定与逐字段绑定不能同时使用');
  const op = bindings.operations.find((item) => item.apiId === props.apiId);
  if (!op) return issue('MISSING_OPERATION', '应用快照中没有该接口', '/apiId');
  if (!op.capabilities.execute.supported)
    return issue('UNSUPPORTED_OPERATION', op.capabilities.execute.message, '/apiId');
  const groups = { path: 'pathParams', query: 'queryParams', header: 'headers' } as const;
  for (const param of op.parameters) {
    if (param.in === 'cookie') continue;
    if (param.in === 'querystring') {
      if (props.queryParams) return issue('INVALID_CALL', '该接口使用整段查询串', '/queryParams');
      if (param.required && !props.queryString)
        return issue('MISSING_INPUT', '需要整段查询串', '/queryString');
      continue;
    }
    const key = groups[param.in];
    if ((param.required || param.in === 'path') && !Object.hasOwn(props[key] ?? {}, param.name))
      return issue(
        'MISSING_INPUT',
        '缺少参数 ' + param.name,
        '/' + key + '/' + flowPointer(param.name),
      );
  }
  for (const [location, key] of Object.entries(groups)) {
    for (const name of Object.keys(props[key] ?? {})) {
      if (!op.parameters.some((p) => p.in === location && p.name === name))
        return issue('INVALID_CALL', '接口没有参数 ' + name, '/' + key + '/' + flowPointer(name));
    }
  }
  if (props.queryString && !op.parameters.some((p) => p.in === 'querystring'))
    return issue('INVALID_CALL', '该接口不接受整段查询串', '/queryString');
  const hasBody = !!(props.bodyParams || props.bodyFields);
  if (!hasBody && !props.mediaType && !op.bodies.some((b) => b.required)) return null;
  const body = props.mediaType
    ? op.bodies.find((b) => b.mediaType === props.mediaType)
    : op.bodies.length === 1
      ? op.bodies[0]
      : undefined;
  if (!body) return issue('INVALID_MEDIA_TYPE', '请选择有效的请求体格式', '/mediaType');
  if (body.required && !hasBody) return issue('MISSING_INPUT', '缺少请求体', '/bodyParams');
  if (props.bodyFields) {
    for (const field of body.fields) {
      if (!field.required || !/^\/[^/]+$/.test(field.path)) continue;
      const key = field.path.slice(1).replaceAll('~1', '/').replaceAll('~0', '~');
      if (!Object.hasOwn(props.bodyFields, key))
        return issue('MISSING_INPUT', '缺少正文字段 ' + key, '/bodyFields' + field.path);
    }
  }
  return null;
};
