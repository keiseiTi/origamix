import type { PageFlow } from '../flow/flow-schema.ts';
import { isHyperValue } from '../flow/hyper-value.ts';
import type { ApiBindingDescription } from './contracts.ts';

type Operation = ApiBindingDescription['operations'][number];

export const responseFields = (op: Operation) => {
  const fields = new Map<string, string>();
  for (const branch of op.responses) {
    if (!branch.status.startsWith('2') && branch.status !== 'default') continue;
    for (const field of branch.fields) {
      const parts = field.path
        .slice(1)
        .split('/')
        .map((key) => key.replaceAll('~1', '/').replaceAll('~0', '~'));
      if (
        parts.some(
          (key) =>
            !key || key.includes('.') || ['__proto__', 'prototype', 'constructor'].includes(key),
        )
      )
        continue;
      const path = parts.join('.');
      fields.set(
        path,
        fields.has(path) && fields.get(path) !== field.type ? 'unknown' : field.type,
      );
    }
  }
  return fields;
};

// Only structured references can be checked without executing user code.
export const resultUsages = (flow: PageFlow, nodeId: string) => {
  const usages: { nodeId: string; path: string }[] = [];
  const prefix = 'result.' + nodeId + '.data.';
  for (const node of Object.values(flow.nodes)) {
    const collect = (value: string) => {
      if (value.startsWith(prefix))
        usages.push({ nodeId: node.id, path: value.slice(prefix.length) });
    };
    const visit = (value: unknown): void => {
      if (isHyperValue(value)) {
        if (value.type === 'contextValue') collect(value.value);
        if (value.type === 'function') for (const item of value.value.params) collect(item.value);
      } else if (value && typeof value === 'object') Object.values(value).forEach(visit);
    };
    visit(node.props);
  }
  return usages;
};
