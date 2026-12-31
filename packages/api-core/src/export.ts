import { stringify } from 'yaml';
import { equalJson, type ApiExportRequest } from '@origamix/shared';
import {
  ApiDocumentError,
  child,
  inspectApiDocument,
  isObject,
  object,
  parseApiDocument,
  type JsonObject,
} from './document.ts';
import { convertSwagger } from './swagger.ts';
import { collectDependencies, expansionBudget } from './dependencies.ts';

type Options = Pick<ApiExportRequest, 'target' | 'examples' | 'addresses'>;
const versions = { '2.0': '2.0', '3.0': '3.0.4', '3.1': '3.1.2', '3.2': '3.2.1' };
const dictionaries = new Set([
  'properties',
  'schemas',
  'definitions',
  'headers',
  'parameters',
  'responses',
  'content',
  'securitySchemes',
  'securityDefinitions',
  'mapping',
  '$defs',
  'patternProperties',
]);
const secret =
  /Bearer\s+\S+|-----BEGIN .*PRIVATE KEY|eyJ[\w-]+\.[\w-]+\.[\w-]+|sk-[\w-]{12,}|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b1[3-9]\d{9}\b|\b\d{17}[\dX]\b|https?:\/\/[^/\s]+@|[?&](?:token|key|api_key|password)=/i;
const sensitive = /password|passwd|secret|authorization|cookie|api[-_]?key|token|密码|密钥/i;
export const checkApiContent = (value: unknown, at = '', key = '') => {
  if (
    typeof value === 'string' &&
    (secret.test(value) || (sensitive.test(key) && !['authorizationUrl', 'tokenUrl'].includes(key)))
  )
    throw new ApiDocumentError(at, '发现疑似凭据或个人信息，请脱敏后重试');
  if (value && typeof value === 'object') {
    for (const [field, item] of Object.entries(value)) {
      if (
        sensitive.test(key) &&
        ['example', 'examples', 'default', 'const', 'enum'].includes(field)
      )
        throw new ApiDocumentError(at, '请清除敏感字段预置值');
      checkApiContent(item, child(at, field), field);
    }
  }
};

export const convertDocument = (source: JsonObject, options: Options) => {
  const document = structuredClone(source);
  const { version, operations, diagnostics } = inspectApiDocument(document);
  if (diagnostics.length) throw diagnostics[0];
  const from = version.slice(0, 3);
  const to = options.target === 'native' ? from : options.target;
  const changing = to !== from;
  const warnings = new Set<string>();
  const visit = (value: unknown, at: string, dictionary = false) => {
    if (Array.isArray(value)) {
      value.forEach((v, i) => visit(v, child(at, String(i))));
      return;
    }
    if (!isObject(value)) return;
    if (!dictionary && changing) {
      if (to < '3.1' && value.type === 'null')
        throw new ApiDocumentError(
          at,
          '仅允许 null 的模型无法降级，请调整错误响应或选择 3.1 以上版本',
        );
      if (
        to < '3.2' &&
        (('query' in value && at.startsWith('/paths/') && at.split('/').length === 3) ||
          value.additionalOperations ||
          value.in === 'querystring' ||
          value.itemSchema ||
          value.prefixEncoding ||
          value.itemEncoding ||
          value.discriminatorMapping)
      )
        throw new ApiDocumentError(at, '目标不支持该 OpenAPI 3.2 特性');
      if (
        to < '3.1' &&
        (value.$defs ||
          value.jsonSchemaDialect ||
          value.webhooks ||
          value.const !== undefined ||
          value.prefixItems ||
          value.unevaluatedProperties !== undefined ||
          typeof value.exclusiveMinimum === 'number' ||
          typeof value.exclusiveMaximum === 'number')
      )
        throw new ApiDocumentError(at, '目标版本无法表示此 JSON Schema 或 Webhook');
      if (
        to === '2.0' &&
        (value.oneOf ||
          value.anyOf ||
          value.not ||
          value.callbacks ||
          value.nullable ||
          value.trace ||
          value.writeOnly)
      )
        throw new ApiDocumentError(at, 'Swagger 无法表示组合、可空或扩展行为');
      if (to >= '3.1' && value.nullable !== undefined) {
        if (value.nullable === true) {
          if (typeof value.type !== 'string' || value.enum)
            throw new ApiDocumentError(at, '请明确可空类型与枚举');
          value.type = [value.type, 'null'];
        }
        delete value.nullable;
      }
      if (to < '3.1' && Array.isArray(value.type)) {
        const types = value.type.filter((t) => t !== 'null');
        if (to === '2.0' || types.length !== 1 || value.type.length !== 2)
          throw new ApiDocumentError(at, '联合类型无法降级');
        value.type = types[0];
        value.nullable = true;
      }
      if (to >= '3.1')
        for (const bound of ['Minimum', 'Maximum']) {
          const exclusive = 'exclusive' + bound;
          const key = bound.toLowerCase();
          if (typeof value[exclusive] === 'boolean') {
            if (value[exclusive] === true && typeof value[key] === 'number') {
              value[exclusive] = value[key];
              delete value[key];
            } else delete value[exclusive];
          }
        }
      if (typeof value.$ref === 'string') {
        if (to === '2.0')
          value.$ref = value.$ref.replace(/^#\/components\/schemas\//, '#/definitions/');
        else if (from === '2.0')
          value.$ref = value.$ref.replace(/^#\/definitions\//, '#/components/schemas/');
      }
    }
    for (const [key, item] of Object.entries(value)) {
      const pointer = child(at, key);
      if (!dictionary && key === '$ref' && (typeof item !== 'string' || !item.startsWith('#/')))
        throw new ApiDocumentError(pointer, '导出前请将外部引用改为本地引用');
      if (!dictionary && ['example', 'examples'].includes(key)) {
        if (!options.examples) {
          delete value[key];
          warnings.add('已移除示例');
        } else if (changing && to < '3.1' && key === 'examples' && Array.isArray(item))
          throw new ApiDocumentError(pointer, '目标不支持多个模型示例');
        continue;
      }
      if (
        !dictionary &&
        !options.addresses &&
        (key === 'servers' || (!at && ['host', 'schemes', 'basePath'].includes(key)))
      ) {
        delete value[key];
        warnings.add('已移除服务地址');
        continue;
      }
      if (!dictionary && ['enum', 'default', 'const'].includes(key)) continue;
      visit(item, pointer, !dictionary && dictionaries.has(key));
    }
  };
  visit(document, '');
  if (changing && (from === '2.0' || to === '2.0'))
    convertSwagger(document, [...operations.values()], to === '2.0');
  if (options.target !== 'native') {
    delete document.swagger;
    delete document.openapi;
    document[to === '2.0' ? 'swagger' : 'openapi'] = versions[options.target];
    if (!document.info) {
      document.info = { title: 'API', version: '1' };
      warnings.add('已补齐 info 标题和版本');
    }
  }
  checkApiContent(document);
  const after = inspectApiDocument(document);
  if (after.operations.size !== operations.size)
    throw new ApiDocumentError('/paths', '转换会遗漏操作');
  const spend = expansionBudget();
  for (const op of after.operations.values()) {
    const { issues } = collectDependencies(document, op, spend);
    if (issues.length) throw new ApiDocumentError(issues[0].pointer, issues[0].message);
  }
  return { document, warnings: [...warnings] };
};

export const serializeDocument = (document: JsonObject, format: 'json' | 'yaml') => {
  const text =
    format === 'yaml'
      ? stringify(document, { aliasDuplicateObjects: false, lineWidth: 0 })
      : JSON.stringify(document, null, 2);
  if (!equalJson(parseApiDocument(text).document, document))
    throw new ApiDocumentError('/', '导出回读不一致');
  return text;
};

export const mergeDocuments = (documents: JsonObject[]) => {
  const result = structuredClone(documents[0]);
  const ids = new Set<string>();
  const routes = new Set<string>();
  for (const [i, doc] of documents.entries()) {
    for (const op of inspectApiDocument(doc).operations.values()) {
      const path = op.path.replace(/\{[^}]+\}/g, '{}');
      const id = op.definition.operationId;
      if (routes.has(op.method + ' ' + path) || (typeof id === 'string' && ids.has(id)))
        throw new ApiDocumentError(op.pointer, '操作 ID 或方法路径冲突，请分文件导出');
      routes.add(op.method + ' ' + path);
      if (typeof id === 'string') ids.add(id);
    }
    if (!i) continue;
    for (const key of new Set([...Object.keys(result), ...Object.keys(doc)])) {
      if (key === 'info') continue;
      if (
        ['paths', 'definitions', 'parameters', 'responses', 'securityDefinitions'].includes(key)
      ) {
        const target = object(result[key]);
        for (const [name, value] of Object.entries(object(doc[key]))) {
          if (Object.hasOwn(target, name))
            throw new ApiDocumentError(child('/' + key, name), '路径或组件重名，请分文件导出');
          target[name] = value;
        }
        result[key] = target;
      } else if (key === 'components') {
        const components = object(result.components);
        for (const [group, items] of Object.entries(object(doc.components))) {
          const target = object(components[group]);
          for (const [name, value] of Object.entries(object(items))) {
            if (Object.hasOwn(target, name))
              throw new ApiDocumentError(
                '/components/' + group + '/' + name,
                '组件重名，请分文件导出',
              );
            target[name] = value;
          }
          components[group] = target;
        }
        result.components = components;
      } else if (!equalJson(result[key], doc[key]))
        throw new ApiDocumentError('/' + key, '服务全局配置不同，请分文件导出');
    }
  }
  return result;
};
