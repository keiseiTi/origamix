import { it, expect } from 'vitest';
import { compareRequest, type Operation } from '../../src/flow-editor/nodes/request-bindings';

it('preserves matching expressions and reports the consuming node before a single request replacement', () => {
  const allowed = { supported: true } as const;
  const op: Operation = {
    apiId: 'list',
    serviceId: 'clinic',
    name: '列表',
    method: 'GET',
    path: '/list',
    contractDigest: 'a'.repeat(64),
    capabilities: { execute: allowed, debug: allowed, document: allowed },
    parameters: [
      { in: 'query', name: 'page', required: true, type: 'integer' },
      { in: 'query', name: 'filter', required: false, type: 'string' },
    ],
    bodies: [],
    responses: [{ status: '200', fields: [{ path: '/records', type: 'array', required: true }] }],
  };
  const next: Operation = {
    ...op,
    apiId: 'search',
    parameters: [
      op.parameters[0]!,
      { in: 'query', name: 'filter', required: true, type: 'boolean' },
    ],
    responses: [{ status: '200', fields: [{ path: '/items', type: 'array', required: true }] }],
  };
  const page = { type: 'contextValue', value: 'state.table.pagination.current' } as const;
  const current = {
    apiId: 'list',
    queryParams: { page, filter: { type: 'string' as const, value: '未分组' } },
  };
  const result = compareRequest(current, op, next, 'load', {
    startId: 'start',
    nodes: {
      show: {
        id: 'show',
        type: 'setElementProps',
        props: {
          setters: [{ value: { type: 'contextValue', value: 'result.load.data.records' } }],
        },
        prev: ['load'],
        next: [],
      },
    },
  });
  expect(result.patch).toEqual({ apiId: 'search', queryParams: { page } });
  expect(result.changes.some((c) => c.includes('show') && c.includes('data.records'))).toBe(true);
  expect(current.queryParams.filter.value).toBe('未分组');
});
