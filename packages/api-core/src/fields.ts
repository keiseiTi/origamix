import type { ApiBindingDescription } from '@origamix/shared';
import { child, list, object, segments, type JsonObject } from './document.ts';

type Field = ApiBindingDescription['operations'][number]['responses'][number]['fields'][number];
type Resolve = (schema: unknown) => JsonObject;

export const fieldType = (schema: JsonObject): Field['type'] => {
  const nonNull = list(schema.type).filter((item) => item !== 'null');
  const type = nonNull.length === 1 ? nonNull[0] : schema.type;
  switch (type) {
    case 'string':
    case 'integer':
    case 'number':
    case 'boolean':
    case 'object':
    case 'array':
    case 'null':
      return type;
    default:
      return schema.properties || schema.allOf ? 'object' : 'unknown';
  }
};

// Flatten object paths only. Array members and recursive edges stay in the dependency graph.
export const fieldsOf = (schema: unknown, resolve: Resolve, dataPath = '') => {
  let root = resolve(schema);
  for (const key of segments(dataPath)) root = resolve(object(root.properties)[key]);
  const fields = new Map<string, Field>();
  const parents = new Set<JsonObject>();
  const visit = (node: JsonObject, path: string) => {
    if (parents.has(node)) return;
    parents.add(node);
    for (const part of list(node.allOf)) visit(resolve(part), path);
    for (const [name, value] of Object.entries(object(node.properties))) {
      const property = resolve(value);
      const key = child(path, name);
      const required = list(node.required).includes(name) || !!fields.get(key)?.required;
      fields.set(key, { path: key, type: fieldType(property), required });
      if (property.properties || property.allOf) visit(property, key);
    }
    parents.delete(node);
  };
  visit(root, '');
  return [...fields.values()];
};
