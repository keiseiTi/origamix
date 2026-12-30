import {
  ApiDocumentError,
  child,
  isObject,
  list,
  object,
  segments,
  type JsonObject,
  type Operation,
} from './document.ts';

export type Diagnostic = { code: string; pointer: string; message: string };
export type Impact = 'description' | 'call' | 'reauthorize';
export type Facts = Record<Impact, Map<string, unknown>>;

const localPointer = (ref: string) => {
  if (!ref.startsWith('#/')) return;
  try {
    const pointer = decodeURIComponent(ref.slice(1));
    if (!/~(?![01])/.test(pointer)) return pointer;
  } catch {
    return;
  }
};
const lookup = (document: JsonObject, pointer: string) => {
  let value: unknown = document;
  for (const key of segments(pointer)) {
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) return;
    value = (value as JsonObject)[key];
  }
  return value;
};

const annotations = new Set([
  'summary',
  'description',
  'title',
  'examples',
  'example',
  'tags',
  'operationId',
  'externalDocs',
]);
const dictionaries = new Set([
  'properties',
  'patternProperties',
  '$defs',
  'definitions',
  'headers',
  'responses',
  'content',
  'encoding',
  'mapping',
]);

export const expansionBudget = () => {
  let remaining = 200000;
  return () => {
    if (--remaining < 0) throw new ApiDocumentError('', '引用展开过多，请缩小选择范围');
  };
};

// Keep one copy per location, even for recursive schemas. Never substitute an expanded tree.
export const collectDependencies = (document: JsonObject, op: Operation, spend: () => void) => {
  const facts: Facts = { description: new Map(), call: new Map(), reauthorize: new Map() };
  const references = new Map<string, unknown>();
  const issues: Diagnostic[] = [];
  const invalid = (pointer: string) =>
    issues.push({
      code: 'UNRESOLVED_REFERENCE',
      pointer,
      message: '请将引用改为文档内存在的 JSON Pointer',
    });

  const visit = (
    value: unknown,
    at: string,
    impact: Impact,
    depth = 0,
    kind: 'definition' | 'dictionary' | 'literal' = 'definition',
  ) => {
    spend();
    if (depth > 96) throw new ApiDocumentError(at, '引用链过深');
    if (!value || typeof value !== 'object') {
      facts[impact].set(at, value);
      return;
    }
    facts[impact].set(at, Array.isArray(value) ? [] : {});
    const isDefinition = kind === 'definition';
    for (const [key, item] of Object.entries(value)) {
      const pointer = child(at, key);
      // A field called "description" is still a field. Sample payloads are opaque data.
      if (isDefinition && annotations.has(key)) {
        facts.description.set(pointer, item);
        continue;
      }
      if (isDefinition && key === '$ref') {
        const target = typeof item === 'string' ? localPointer(item) : undefined;
        if (!target) invalid(pointer);
        else if (!references.has(target)) {
          const resolved = lookup(document, target);
          if (!isObject(resolved)) invalid(pointer);
          else {
            references.set(target, resolved);
            visit(resolved, target, impact, depth + 1);
          }
        }
      }
      const next =
        isDefinition && (key === 'servers' || key === 'security') ? 'reauthorize' : impact;
      const literal =
        kind === 'literal' || (isDefinition && ['const', 'enum', 'default'].includes(key));
      const dictionary = isDefinition && dictionaries.has(key);
      const childKind = literal ? 'literal' : dictionary ? 'dictionary' : 'definition';
      visit(item, pointer, next, depth + 1, childKind);
    }
  };

  const { definition, pathItem, path, pointer } = op;
  const base = child('/paths', path);
  visit(definition, pointer, 'call');
  if (pathItem.parameters) visit(pathItem.parameters, base + '/parameters', 'call');
  for (const key of ['swagger', 'openapi', 'jsonSchemaDialect', 'consumes', 'produces']) {
    if (key in document && !(key in definition)) visit(document[key], '/' + key, 'call');
  }
  if (!definition.servers) {
    if (pathItem.servers) visit(pathItem.servers, base + '/servers', 'reauthorize');
    else if (document.servers) visit(document.servers, '/servers', 'reauthorize');
  }
  for (const key of ['host', 'basePath', 'schemes'])
    if (key in document) visit(document[key], '/' + key, 'reauthorize');

  if (!definition.security && document.security)
    visit(document.security, '/security', 'reauthorize');
  const schemes = document.swagger ? '/securityDefinitions' : '/components/securitySchemes';
  for (const requirement of list(definition.security ?? document.security)) {
    for (const key of Object.keys(object(requirement))) {
      const location = child(schemes, key);
      const scheme = lookup(document, location);
      if (scheme === undefined) invalid(location);
      else visit(scheme, location, 'reauthorize');
    }
  }

  const resolve = (value: unknown): JsonObject => {
    spend();
    const seen = new Set<string>();
    let node = object(value);
    while (typeof node.$ref === 'string') {
      const target = localPointer(node.$ref);
      if (!target) return {};
      if (seen.has(target)) {
        invalid(target + '/$ref');
        return {};
      }
      spend();
      seen.add(target);
      node = object(references.get(target));
    }
    return node;
  };
  return { facts, references, issues, resolve };
};

export const digestContract = async (facts: Facts) => {
  const entries = [...facts.call, ...facts.reauthorize].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  const bytes = new TextEncoder().encode(JSON.stringify(entries));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
};
