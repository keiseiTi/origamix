import { collectDependencies, expansionBudget } from './dependencies.ts';
import { ApiDocumentError, object, segments, type JsonObject, type Operation } from './document.ts';

// Build an allowlist from the same graph as compilation. Never copy sibling paths or whole components.
export const selectApiDocument = (
  document: JsonObject,
  operations: Operation[],
  preserve = false,
) => {
  const paths: JsonObject = {};
  const selected: JsonObject = { paths, info: { title: 'Application API', version: '1' } };
  for (const key of ['openapi', 'swagger', 'jsonSchemaDialect', 'consumes', 'produces', 'security'])
    if (Object.hasOwn(document, key)) selected[key] = document[key];

  const spend = expansionBudget();
  const roots = new Set<string>();
  const examples = new Set<string>();
  for (const op of operations) {
    const { path, pathItem, pointer, definition } = op;
    const target = object(paths[path]);
    paths[path] = target;
    if (preserve)
      for (const key of ['summary', 'description', 'servers'])
        if (key in pathItem) target[key] = pathItem[key];
    if (pathItem.parameters) target.parameters = pathItem.parameters;
    const [, , method, custom] = segments(pointer);
    if (custom) {
      const methods = object(target.additionalOperations);
      methods[custom] = definition;
      target.additionalOperations = methods;
    } else target[method] = definition;
    const { facts, references, issues } = collectDependencies(document, op, spend);
    if (issues[0]) throw new ApiDocumentError(issues[0].pointer, issues[0].message);
    for (const key of references.keys()) roots.add(key);
    for (const key of facts.reauthorize.keys())
      if (/^\/(components\/securitySchemes|securityDefinitions)\/[^/]+$/.test(key)) roots.add(key);
    for (const key of facts.description.keys())
      if (/\/(example|examples)$/.test(key)) examples.add(key);
  }
  for (const pointer of roots) {
    const keys = segments(pointer);
    const count = keys[0] === 'components' ? 3 : 2;
    if (
      keys.length !== count ||
      !/^(?:\/components\/(?:parameters|requestBodies|responses|schemas|headers|securitySchemes)|\/(?:definitions|responses|parameters|securityDefinitions))\/[^/]+$/.test(
        pointer,
      )
    )
      throw new ApiDocumentError(pointer, '请使用可独立复制的组件引用');
    let from = document;
    let to = selected;
    for (const key of keys.slice(0, -1)) {
      from = object(from[key]);
      const next = object(to[key]);
      to[key] = next;
      to = next;
    }
    const name = keys[count - 1];
    to[name] = from[name];
  }
  const copy = structuredClone(selected);
  if (preserve) {
    for (const key of ['info', 'servers', 'schemes', 'host', 'basePath', 'tags', 'externalDocs'])
      if (key in document) copy[key] = structuredClone(document[key]);
    return copy;
  }
  for (const pointer of examples) {
    const keys = segments(pointer);
    let parent: unknown = copy;
    for (const key of keys.slice(0, -1)) parent = (parent as JsonObject | undefined)?.[key];
    delete object(parent)[keys[keys.length - 1]];
  }
  return copy;
};
