import { expect, it } from 'vitest';
import { Check } from '@sinclair/typebox/value';
import { apiCallIssue, ApiCallResultSchema, type ApiBindingDescription } from '@/index';

const init = { scope: 'initialization', nodeId: 'lookup' } as const;
const page = { scope: 'page', flowId: 'load/one', nodeId: 'a~b' } as const;
const bindings: ApiBindingDescription = {
  version: 1,
  projectId: 'project_app',
  snapshotId: 'installed',
  revision: 1,
  operations: [
    {
      apiId: 'save',
      method: 'PUT',
      path: '/patients/{id}',
      serviceId: 'clinic',
      contractDigest: '1'.repeat(64),
      name: '保存',
      capabilities: {
        document: { supported: true },
        debug: { supported: true },
        execute: { supported: true },
      },
      parameters: [{ in: 'path', name: 'id', type: 'string', required: true }],
      bodies: [
        {
          mediaType: 'application/json',
          required: true,
          fields: [{ path: '/name', required: true, type: 'string' }],
        },
      ],
      responses: [{ status: '204', fields: [] }],
    },
  ],
};
const value = { type: 'string', value: 'synthetic' };
const update = { apiId: 'save', pathParams: { id: value }, bodyFields: { name: value } };

it('uses the same executable request rules in page and initialization nodes, rejecting old mock bypasses', () => {
  const custom = { url: { type: 'string', value: '/patients' }, method: 'get' };
  for (const where of [page, init]) {
    expect(apiCallIssue(custom, where, bindings)).toBeNull();
    expect(apiCallIssue(update, where, bindings)).toBeNull();
    for (const props of [custom, update])
      expect(
        apiCallIssue({ ...props, apiContract: { mockJson: '{}' } }, where, bindings)?.code,
      ).toBe('INVALID_CALL');
    expect(
      apiCallIssue({ ...custom, url: { type: 'string', value: '  ' } }, where, bindings)?.code,
    ).toBe('INVALID_CALL');
  }
  expect(apiCallIssue({ ...update, bodyFields: {} }, page, bindings)?.pointer).toBe(
    '/flows/load~1one/nodes/a~0b/props/bodyFields/name',
  );
  expect(apiCallIssue({ ...update, pathParams: {} }, init, bindings)?.pointer).toBe(
    '/application/onInit/flow/nodes/lookup/props/pathParams/id',
  );
  expect(apiCallIssue({ ...update, mediaType: 'multipart/form-data' }, page, bindings)?.code).toBe(
    'INVALID_MEDIA_TYPE',
  );
  expect(apiCallIssue({ ...update, bodyParams: value }, init, bindings)?.code).toBe('INVALID_CALL');
});

it('does not grant execution from document or debug support', () => {
  const limited = structuredClone(bindings);
  limited.operations[0]!.capabilities.execute = {
    supported: false,
    code: 'STREAM',
    pointer: '/paths/~1events',
    message: '需要流式消费',
  };
  expect(apiCallIssue(update, page, limited)?.code).toBe('UNSUPPORTED_OPERATION');
});

it('keeps cancellation and timeout distinct from HTTP and business failures', () => {
  const failed = { ok: false, error: 'request failed', data: null };
  for (const kind of ['cancelled', 'timeout']) {
    expect(Check(ApiCallResultSchema, { ...failed, status: 0, kind })).toBe(true);
    expect(Check(ApiCallResultSchema, { ...failed, status: 200, kind })).toBe(false);
  }
  expect(Check(ApiCallResultSchema, { ...failed, status: 200, kind: 'business' })).toBe(true);
  expect(Check(ApiCallResultSchema, { ...failed, status: 401, kind: 'http' })).toBe(true);
  expect(Check(ApiCallResultSchema, { ok: true, status: 0, data: null, error: null })).toBe(false);
});
