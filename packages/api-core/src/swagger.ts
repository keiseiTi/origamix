import {
  ApiDocumentError,
  isObject,
  list,
  object,
  type JsonObject,
  type Operation,
} from './document.ts';

// Swagger 2 splits bodies and media types across several levels. Never choose an arbitrary format.
const block = (pointer: string, reason: string): never => {
  throw new ApiDocumentError(pointer, reason);
};
const common = ['name', 'in', 'description', 'required', 'allowEmptyValue', 'deprecated'];
const splitParameter = (value: JsonObject) => {
  const parameter: JsonObject = {},
    schema: JsonObject = {};
  for (const [key, item] of Object.entries(value))
    (common.includes(key) ? parameter : schema)[key] = item;
  return { parameter, schema };
};
const content = (schema: unknown, formats: unknown) => {
  const media = list(formats);
  if (!media.length) block('/', 'Swagger 正文缺少 consumes 或 produces，无法确定编码');
  return Object.fromEntries(media.map((type) => [String(type), { schema }]));
};
const single = (value: unknown, at: string) => {
  const entries = Object.entries(object(value));
  if (entries.length !== 1) block(at, 'Swagger 2.0 需要唯一的正文格式');
  const [format, media] = entries[0];
  if (Object.keys(object(media)).some((k) => !['schema', 'example'].includes(k)))
    block(at, '媒体类型含无法转换的扩展或编码');
  return { format, schema: object(media).schema, example: object(media).example };
};
const upgradeOperation = (doc: JsonObject, { definition: op, pointer }: Operation) => {
  const params = [];
  for (const value of list(op.parameters)) {
    const param = object(value);
    if (param.$ref) block(pointer, '跨 Swagger 版本请先内联参数');
    if (param.in === 'body') {
      const { schema, required, description } = param;
      op.requestBody = {
        content: content(schema, op.consumes ?? doc.consumes),
        ...(required !== undefined ? { required } : {}),
        ...(description ? { description } : {}),
      };
    } else {
      if (param.in === 'formData' || param.collectionFormat || param.type === 'array')
        block(pointer, '表单或集合序列化需要人工确认');
      const { parameter, schema } = splitParameter(param);
      params.push({ ...parameter, schema });
    }
  }
  if (op.parameters) op.parameters = params;
  for (const value of Object.values(object(op.responses))) {
    const response = object(value);
    if (response.headers || response.examples || response.$ref)
      block(pointer, '请先内联响应并核对响应头和示例');
    if (response.schema) response.content = content(response.schema, op.produces ?? doc.produces);
    delete response.schema;
  }
  delete op.consumes;
  delete op.produces;
};
const downgradeOperation = ({ definition: op, pointer }: Operation) => {
  const params = list(op.parameters).map((value) => {
    const param = object(value);
    if (
      param.style ||
      param.explode !== undefined ||
      param.allowReserved ||
      param.content ||
      param.$ref ||
      param.deprecated ||
      param.in === 'cookie' ||
      param.in === 'querystring'
    )
      block(pointer, '参数位置或序列化无法由 Swagger 2.0 表达');
    const { schema, ...rest } = param;
    if (
      !isObject(schema) ||
      !['string', 'boolean', 'integer', 'number'].includes(String(object(schema).type)) ||
      Object.keys(object(schema)).some((k) => common.includes(k))
    )
      block(pointer, 'Swagger 2.0 非正文参数仅支持简单标量转换');
    return { ...rest, ...object(schema) };
  });
  if (op.requestBody) {
    const { content, required, description, ...extra } = object(op.requestBody);
    const { format, schema, example } = single(content, pointer);
    if (
      !schema ||
      example !== undefined ||
      Object.keys(extra).length ||
      /multipart|urlencoded/.test(format)
    )
      block(pointer, '此请求体无法无损降级');
    params.push({
      in: 'body',
      name: 'body',
      schema,
      ...(required !== undefined ? { required } : {}),
      ...(description ? { description } : {}),
    });
    op.consumes = [format];
    delete op.requestBody;
  }
  if (params.length) op.parameters = params;
  const produces = new Set<string>();
  for (const [status, value] of Object.entries(object(op.responses))) {
    const response = object(value);
    if (status.includes('XX') || response.headers || response.links || response.$ref)
      block(pointer + '/responses/' + status, '状态码范围、响应头、链接或引用无法安全降级');
    if (!response.content) continue;
    const { format, schema, example } = single(response.content, pointer);
    if (!schema || example !== undefined) block(pointer, '请检查响应结构或关闭示例导出');
    produces.add(format);
    response.schema = schema;
    delete response.content;
  }
  if (produces.size > 1) block(pointer, '不同状态使用了不同媒体类型，无法共享 produces');
  if (produces.size) op.produces = [...produces];
};

export const convertSwagger = (doc: JsonObject, operations: Operation[], toSwagger: boolean) => {
  for (const op of operations) {
    if (
      op.pathItem.parameters ||
      op.definition.servers ||
      op.pathItem.servers ||
      op.definition.callbacks ||
      op.definition.schemes
    )
      block(op.pointer, '请先内联路径参数并核对局部服务地址、协议和回调');
    if (toSwagger) downgradeOperation(op);
    else upgradeOperation(doc, op);
  }
  const components = object(doc.components);
  if (toSwagger) {
    if (Object.keys(components).some((k) => !['schemas', 'securitySchemes'].includes(k)))
      block('/components', '仅支持内联参数和响应，请先处理其他组件');
    if (components.schemas) doc.definitions = components.schemas;
    if (components.securitySchemes) doc.securityDefinitions = components.securitySchemes;
    if (doc.servers) {
      const servers = list(doc.servers);
      const url = object(servers[0]).url;
      if (
        servers.length !== 1 ||
        typeof url !== 'string' ||
        !URL.canParse(url) ||
        String(url).includes('{')
      )
        throw new ApiDocumentError('/servers', '仅能转换一个固定绝对地址');
      const parsed = new URL(url);
      doc.host = parsed.host;
      doc.schemes = [parsed.protocol.slice(0, -1)];
      doc.basePath = parsed.pathname;
    }
    delete doc.servers;
    delete doc.components;
  } else {
    if (doc.parameters || doc.responses) block('/', '请先内联 Swagger 参数与响应');
    if (doc.definitions) components.schemas = doc.definitions;
    if (doc.securityDefinitions) components.securitySchemes = doc.securityDefinitions;
    if (Object.keys(components).length) doc.components = components;
    if (doc.host) {
      if (!list(doc.schemes).length) block('/schemes', '服务缺少协议');
      doc.servers = list(doc.schemes).map((s) => ({
        url: s + '://' + doc.host + (doc.basePath ?? ''),
      }));
    } else if (doc.basePath) doc.servers = [{ url: doc.basePath }];
    for (const key of [
      'definitions',
      'securityDefinitions',
      'host',
      'schemes',
      'basePath',
      'consumes',
      'produces',
    ])
      delete doc[key];
  }
  for (const value of Object.values(
    object(toSwagger ? doc.securityDefinitions : components.securitySchemes),
  )) {
    const scheme = object(value);
    if (scheme.type === 'apiKey' && scheme.in !== 'cookie') continue;
    if (!toSwagger && scheme.type === 'basic') {
      scheme.type = 'http';
      scheme.scheme = 'basic';
    } else if (toSwagger && scheme.type === 'http' && scheme.scheme === 'basic') {
      scheme.type = 'basic';
      delete scheme.scheme;
    } else block('/security', '目标版本不能等价表达此认证方案');
  }
};
