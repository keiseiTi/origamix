import { parseDocument } from 'yaml';
import { emptyProjectApi, isProjectApiDocument, type ApiImportPreview } from '@origamix/shared';
import { invalid } from '../../errors';

type Row = Record<string, unknown>;
const row = (value: unknown): Row => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw invalid('未知结构，预期对象');
  return value as Row;
};
const label = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const readSpec = (text: string) => {
  if (Buffer.byteLength(text) > 1024 * 1024) throw invalid('单次导入上限为 1 MB');
  try {
    const doc = parseDocument(text, {
      schema: 'core',
      resolveKnownTags: false,
      prettyErrors: false,
    });
    if (doc.errors.length || doc.warnings.length) throw invalid('文档格式错误');
    return row(doc.toJS({ maxAliasCount: 0 }));
  } catch {
    throw invalid('请检查 JSON / YAML 语法、重复键或不支持的锚点引用');
  }
};

// Only traverse the requested local JSON pointer. Limit total expansion, even across operations.
const resolver = (root: Row) => {
  let remaining = 100000;
  let budget = 4000000;
  const resolve = (value: unknown, stack: string[] = []): Row => {
    if (--remaining < 0 || stack.length > 30) throw invalid('引用展开超限');
    const obj = row(value);
    // Charge repeated definitions before building a potentially much larger JSON response.
    for (const [key, field] of Object.entries(obj)) {
      budget -= key.length + 1;
      if (typeof field === 'string') budget -= field.length;
      if (Array.isArray(field))
        for (const item of field) budget -= typeof item === 'string' ? item.length : 1;
      if (budget < 0) throw invalid('引用展开超限');
    }
    if (!Object.hasOwn(obj, '$ref')) return obj;
    const { $ref, ...rest } = obj;
    if (typeof $ref !== 'string' || !$ref.startsWith('#/')) throw invalid('不支持外部引用');
    if (stack.includes($ref)) throw invalid('循环引用 ' + $ref);
    let target: unknown = root;
    for (const part of $ref.slice(2).split('/')) {
      const key = decodeURIComponent(part).replaceAll('~1', '/').replaceAll('~0', '~');
      if (!target || typeof target !== 'object' || !Object.hasOwn(target, key))
        throw invalid('本地引用不存在 ' + $ref);
      target = (target as Row)[key];
    }
    return { ...resolve(target, [...stack, $ref]), ...rest };
  };
  return resolve;
};

const methods = ['get', 'post', 'put', 'patch', 'delete'] as const;
type Candidate = ApiImportPreview['operations'][number];
const readOperation = (
  resolve: ReturnType<typeof resolver>,
  path: string,
  method: Candidate['method'],
  common: unknown,
  op: Row,
  warn: (msg: string) => void,
): Candidate => {
  const schema = (raw: unknown, depth = 0, ancestors = new Set<unknown>()): Row => {
    if (depth > 20) throw invalid('Schema 嵌套过深');
    if (ancestors.has(raw)) throw invalid('Schema 循环引用');
    const fields = resolve(raw);
    const next = (child: unknown) => schema(child, depth + 1, new Set([...ancestors, raw]));
    const output: Row = {};
    for (const [key, value] of Object.entries(fields)) {
      if (
        [
          'type',
          'description',
          'title',
          'format',
          'nullable',
          'minLength',
          'maxLength',
          'minimum',
          'maximum',
          'minItems',
          'maxItems',
          'pattern',
          'readOnly',
          'writeOnly',
          'uniqueItems',
          'multipleOf',
          'exclusiveMinimum',
          'exclusiveMaximum',
        ].includes(key)
      ) {
        if (typeof value === 'object' && !(key === 'type' && Array.isArray(value)))
          throw invalid('未知 Schema 属性 ' + key);
        if (key === 'type' && value === 'file') {
          output.type = 'string';
          output.format = 'binary';
        } else output[key] = value;
      } else if (key === 'enum' || key === 'required') {
        if (!Array.isArray(value) || value.some((v) => v !== null && typeof v === 'object'))
          throw invalid('不支持的 ' + key);
        output[key] = value;
      } else if (key === 'properties') {
        output.properties = Object.fromEntries(
          Object.entries(row(value)).map(([k, v]) => [k, next(v)]),
        );
      } else if (key === 'items' || key === 'additionalProperties') {
        output[key] =
          key === 'additionalProperties' && typeof value === 'boolean' ? value : next(value);
      } else if (['allOf', 'oneOf', 'anyOf'].includes(key) && Array.isArray(value)) {
        output[key] = value.map(next);
      } else if (
        !['example', 'examples', 'default', 'deprecated', 'xml', 'externalDocs'].includes(key)
      ) {
        warn('未识别的 Schema 字段 ' + key);
      }
    }
    return output;
  };
  const content = (item: Row) => {
    if (item.schema !== undefined) return schema(item.schema);
    if (!item.content) return;
    const types = Object.entries(row(item.content));
    const chosen = types.find(([name]) => name === 'application/json') ?? types[0];
    if (!chosen) return;
    if (types.length > 1 || !chosen[0].includes('json')) warn('仅提取 ' + chosen[0] + ' 的结构');
    return schema(row(chosen[1]).schema);
  };
  if (op.tags !== undefined && (!Array.isArray(op.tags) || op.tags.some((tag) => !label(tag))))
    throw invalid('tags 应为非空字符串列表');
  if (op.operationId !== undefined && !label(op.operationId))
    throw invalid('operationId 应为非空字符串');
  if (op.callbacks || op.servers || op.security) warn('未导入回调、服务地址或认证配置');
  const params = new Map<string, Row>();
  for (const list of [common, op.parameters]) {
    if (list === undefined) continue;
    if (!Array.isArray(list)) throw invalid('parameters 应为数组');
    for (const item of list) {
      const param = resolve(item);
      if (!label(param.name) || !label(param.in)) throw invalid('参数缺少名称或位置');
      params.set(label(param.in) + ':' + label(param.name), param);
    }
  }
  const groups = new Map<string, { properties: Row; required: string[]; type: string }>();
  const add = (group: string, key: string, field: Row, required: boolean) => {
    const current = groups.get(group) ?? { properties: {}, required: [], type: 'object' };
    Object.defineProperty(current.properties, key, {
      value: field,
      enumerable: true,
      configurable: true,
    });
    if (required) current.required.push(key);
    groups.set(group, current);
  };
  const request: Row = {};
  const required: string[] = [];
  const keys = new Set(Array.from(path.matchAll(/\{([^{}]+)\}/g), (m) => m[1]));
  for (const p of params.values()) {
    const key = label(p.name);
    const group = label(p.in);
    if (group === 'body') {
      request.body = schema(p.schema);
      if (p.required) required.push('body');
      continue;
    }
    if (!['path', 'query', 'header', 'formData'].includes(group)) {
      warn('未支持的参数位置 ' + group);
      continue;
    }
    if (group === 'path' && !keys.has(key)) throw invalid('路径中未找到参数 ' + key);
    if (group === 'path') keys.delete(key);
    const field =
      content(p) ??
      schema(
        Object.fromEntries(
          Object.entries(p).filter(
            ([k]) => !['name', 'in', 'required', 'collectionFormat'].includes(k),
          ),
        ),
      );
    if (!Object.keys(field).length) warn('未声明参数类型 ' + key);
    add(group === 'formData' ? 'body' : group, key, field, group === 'path' || p.required === true);
  }
  for (const key of keys) {
    warn('路径参数 ' + key + ' 缺少定义，按字符串处理');
    add('path', key, { type: 'string' }, true);
  }
  for (const [group, fields] of groups) {
    request[group] = fields;
    if (fields.required.length) required.push(group);
  }
  if (op.requestBody !== undefined) {
    const body = resolve(op.requestBody);
    request.body = content(body);
    if (!request.body) throw invalid('请求体缺少 Schema');
    if (body.required) required.push('body');
  }
  const responses = Object.entries(row(op.responses ?? {}));
  const success = responses.filter(([code]) => /^2(\d\d|XX)$/.test(code));
  if (success.length > 1) warn('仅提取首个成功响应');
  const response = success[0] ?? responses.find(([code]) => code === 'default');
  const responseSchema = response && content(resolve(response[1]));
  if (!responseSchema && response?.[0] !== '204') warn('没有可识别的成功响应 Schema');
  const operationId = label(op.operationId);
  const name = label(op.summary) || operationId || method + ' ' + path;
  const tags = Array.isArray(op.tags) ? [...new Set(op.tags.map(label).filter(Boolean))] : [];
  const result = {
    method,
    path,
    name,
    tags,
    ...(operationId ? { operationId } : {}),
    requestSchema: { type: 'object', properties: request, required },
    ...(responseSchema ? { responseSchema } : {}),
  };
  if (
    !isProjectApiDocument({
      ...emptyProjectApi('project_import'),
      services: [{ serviceId: 'service', name: 'service', endpoints: [] }],
      operations: [{ ...result, apiId: 'api', serviceId: 'service' }],
    })
  )
    throw invalid('路径、名称、标签或 Schema 不符合项目规范');
  return result;
};

export const parseApiSpec = (text: string): ApiImportPreview => {
  const root = readSpec(text);
  if (root.swagger !== '2.0' && !/^3\.[01](?:\.\d+)?$/.test(label(root.openapi)))
    throw invalid('仅支持 Swagger 2.0、OpenAPI 3.0 和 3.1');
  const resolve = resolver(root);
  const preview: ApiImportPreview = { operations: [], warnings: [], failures: [] };
  let bytes = 0;
  for (const [path, raw] of Object.entries(row(root.paths))) {
    if (preview.failures.length > 5000) throw invalid('错误条目过多，请拆分后导入');
    if (path.length > 1024 || !path.startsWith('/')) {
      preview.failures.push(path.slice(0, 100) + ' · 无效路径');
      continue;
    }
    let item: Row;
    try {
      item = resolve(raw);
    } catch (e) {
      preview.failures.push(path + ' · ' + (e as Error).message);
      continue;
    }
    if (!Object.keys(item).length) preview.failures.push(path + ' · 路径没有接口定义');
    for (const [key, value] of Object.entries(item)) {
      if (['parameters', 'summary', 'description', 'servers'].includes(key) || key.startsWith('x-'))
        continue;
      const prefix = key.toUpperCase() + ' ' + path + ' · ';
      if (!methods.some((m) => m === key)) {
        if (preview.failures.length >= 5000) throw invalid('错误条目过多，请拆分后导入');
        preview.failures.push(prefix.slice(0, 150) + '未支持的方法或路径结构');
        continue;
      }
      const warnings = new Set<string>();
      try {
        const candidate = readOperation(
          resolve,
          path,
          key.toUpperCase() as Candidate['method'],
          item.parameters,
          resolve(value),
          (msg) => warnings.add(msg),
        );
        bytes += Buffer.byteLength(JSON.stringify(candidate));
        preview.operations.push(candidate);
        preview.warnings.push(...Array.from(warnings, (msg) => prefix + msg));
      } catch (e) {
        preview.failures.push(prefix + (e as Error).message);
      }
      if (
        bytes > 1800000 ||
        preview.operations.length > 5000 ||
        preview.warnings.length + preview.failures.length > 5000
      )
        throw invalid('展开后文档过大，请拆分后导入');
    }
  }
  if (!preview.operations.length && !preview.failures.length) throw invalid('未找到可导入的接口');
  return preview;
};
