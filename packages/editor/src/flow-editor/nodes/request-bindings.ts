import {
  responseFields,
  resultUsages,
  type ApiBindingDescription,
  type ApiRequestReference,
  type PageFlow,
} from '@origamix/shared';

export type Operation = ApiBindingDescription['operations'][number];
export const groups = {
  path: 'pathParams',
  query: 'queryParams',
  header: 'headers',
  body: 'bodyFields',
} as const;

export const inputFields = (op: Operation, mediaType?: string) => {
  const body = mediaType
    ? op.bodies.find((item) => item.mediaType === mediaType)
    : op.bodies.length === 1
      ? op.bodies[0]
      : undefined;
  const fields =
    body?.fields
      .filter((field) => /^\/[^/]+$/.test(field.path))
      .map((field) => ({
        ...field,
        name: field.path.slice(1).replaceAll('~1', '/').replaceAll('~0', '~'),
      })) ?? [];
  return {
    body,
    fields,
    groups: {
      path: op.parameters.filter((p) => p.in === 'path'),
      query: op.parameters.filter((p) => p.in === 'query'),
      header: op.parameters.filter((p) => p.in === 'header'),
      body: fields,
    },
  };
};

// Build a proposed replacement without touching LogicFlow. Confirm once to create one undo step.
export const compareRequest = (
  reference: ApiRequestReference,
  before: Operation | undefined,
  after: Operation | undefined,
  nodeId: string,
  flow?: PageFlow,
) => {
  const patch: Record<string, unknown> = { apiId: after?.apiId };
  const changes: string[] = [];
  if (!before || !after) return { patch, changes: ['切换来源会替换当前请求配置。'] };
  const previous = inputFields(before, reference.mediaType);
  const next = inputFields(after, previous.body?.mediaType);
  if (next.body) patch.mediaType = next.body.mediaType;
  for (const group of Object.keys(groups) as (keyof typeof groups)[]) {
    const key = groups[group];
    const kept = Object.entries(reference[key] ?? {}).filter(([name]) => {
      const old = previous.groups[group].find((field) => field.name === name);
      const field = next.groups[group].find((field) => field.name === name);
      const compatible = !!old && old.type === field?.type;
      changes.push((compatible ? '保留 ' : '移除 ') + group + '.' + name);
      return compatible;
    });
    if (kept.length) patch[key] = Object.fromEntries(kept);
    for (const field of next.groups[group])
      if (field.required && !kept.some(([key]) => key === field.name))
        changes.push('需绑定 ' + group + '.' + field.name);
  }
  if (reference.bodyParams) {
    const compatible =
      previous.body && next.body && JSON.stringify(previous.fields) === JSON.stringify(next.fields);
    if (compatible) patch.bodyParams = reference.bodyParams;
    changes.push(compatible ? '保留整体请求体' : '移除整体请求体，请重新核对');
  }
  if (reference.queryString) {
    if (after.parameters.some((p) => p.in === 'querystring'))
      patch.queryString = reference.queryString;
    else changes.push('移除整段查询串');
  }
  const oldFields = responseFields(before);
  const fields = responseFields(after);
  if (flow)
    for (const usage of resultUsages(flow, nodeId)) {
      if (!fields.has(usage.path) || fields.get(usage.path) !== oldFields.get(usage.path))
        changes.push('请检查节点 ' + usage.nodeId + ' 的 data.' + usage.path);
    }
  return { patch, changes };
};
