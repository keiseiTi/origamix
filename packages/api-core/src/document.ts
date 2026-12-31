import { isSafePropertyKey } from '@origamix/shared';
import { parseDocument } from 'yaml';

export type JsonObject = Record<string, unknown>;
export const isObject = (value: unknown): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
export const object = (value: unknown): JsonObject => (isObject(value) ? value : {});
export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const child = (pointer: string, key: string) =>
  pointer + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1');
export const segments = (pointer: string) =>
  pointer
    .split('/')
    .slice(1)
    .map((key) => key.replaceAll('~1', '/').replaceAll('~0', '~'));

export class ApiDocumentError extends Error {
  constructor(
    readonly pointer: string,
    message: string,
  ) {
    super(message);
  }
}

const maxBytes = 2 * 1024 * 1024;
const checkSize = (text: string) => {
  if (new TextEncoder().encode(text).length > maxBytes)
    throw new ApiDocumentError('', '服务文档不能超过 2 MiB');
};

// Drafts also arrive as objects from the host. Apply the same limits without relying on the parser.
const checkDocument = (document: JsonObject) => {
  let nodes = 0;
  const visit = (value: unknown, pointer: string, depth: number) => {
    if (++nodes > 50000 || depth > 64 || pointer.length > 1800)
      throw new ApiDocumentError(pointer, '请拆分过大或嵌套过深的服务文档');
    if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'boolean' ||
      Number.isFinite(value)
    )
      return;
    if (typeof value !== 'object') throw new ApiDocumentError(pointer, '请使用有效的 JSON 值');
    for (const [key, item] of Object.entries(value)) {
      if (!isSafePropertyKey(key)) throw new ApiDocumentError(pointer, '文档包含不安全的字段名');
      visit(item, child(pointer, key), depth + 1);
    }
  };
  visit(document, '', 0);
  checkSize(JSON.stringify(document));
};

export type Operation = {
  method: string;
  path: string;
  pointer: string;
  pathItem: JsonObject;
  definition: JsonObject;
};

export const inspectApiDocument = (document: JsonObject) => {
  checkDocument(document);
  const swagger = document.swagger === '2.0';
  const version = swagger ? '2.0' : document.openapi;
  if (
    typeof version !== 'string' ||
    (swagger
      ? document.openapi !== undefined
      : document.swagger !== undefined || !/^3\.[012]\.\d+$/.test(version))
  )
    throw new ApiDocumentError('/openapi', '仅支持 Swagger 2.0 和 OpenAPI 3.0、3.1、3.2');
  const modern = version.startsWith('3.2.');
  const methods = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];
  if (!swagger) methods.push('trace');
  if (modern) methods.push('query');

  if (document.paths !== undefined && !isObject(document.paths))
    throw new ApiDocumentError('/paths', '路径集合必须是对象');
  const diagnostics: ApiDocumentError[] = [];
  const operations = new Map<string, Operation>();
  for (const [path, item] of Object.entries(object(document.paths))) {
    if (!path.startsWith('/')) continue;

    const at = child('/paths', path);
    if (!isObject(item)) {
      diagnostics.push(new ApiDocumentError(at, '路径定义必须是对象'));
      continue;
    }
    const pathItem = item;
    if ('$ref' in pathItem) {
      diagnostics.push(new ApiDocumentError(at + '/$ref', '当前导入范围需要内联路径定义'));
      continue;
    }
    const add = (method: string, pointer: string, value: unknown) => {
      if (!isObject(value)) {
        diagnostics.push(new ApiDocumentError(pointer, '操作必须是对象'));
        return;
      }
      operations.set(pointer, { method, path, pointer, pathItem, definition: value });
    };
    for (const key of methods) {
      if (key in pathItem) add(key.toUpperCase(), child(at, key), pathItem[key]);
    }
    if (modern) {
      for (const [method, value] of Object.entries(object(pathItem.additionalOperations)))
        add(method, child(at + '/additionalOperations', method), value);
    }
  }
  const models = swagger ? document.definitions : object(document.components).schemas;
  const root = swagger ? '/definitions' : '/components/schemas';
  return {
    document,
    version,
    operations,
    diagnostics,
    modelPointers: Object.keys(object(models)).map((key) => child(root, key)),
  };
};

export const parseApiDocument = (text: string) => {
  checkSize(text);
  let value: unknown;
  try {
    const parsed = parseDocument(text, { stringKeys: true, prettyErrors: false });
    if (parsed.errors.length || parsed.warnings.length) throw new Error();
    value = parsed.toJS({ maxAliasCount: 0 });
  } catch {
    throw new ApiDocumentError('', '请检查 JSON 或 YAML 语法、重复键和别名');
  }
  return inspectApiDocument(object(value));
};
