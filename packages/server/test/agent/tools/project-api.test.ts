import { it, expect, vi } from 'vitest';
import { patientApi, patientDetail } from '../../fixtures/patients';
import { projectApiTools, summarizeApi } from '@/agent/tools/project-api';
import { assertApiDependencies, assertApiBindings } from '@/schema/validation/schema-validation';

it('searches only the current catalog and reads patient contracts without sending traffic', async () => {
  const catalog = patientApi('project_test');
  const list = catalog.operations.find((op) => op.apiId === 'list')!;
  list.requestSchema!.example = { token: 'private-token' };
  const [search, read] = projectApiTools(catalog);
  const signal = new AbortController().signal;
  const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('unexpected network'));
  try {
    const summary = summarizeApi(catalog);
    const result = await search!.execute({ query: '患者 GET' }, signal);
    expect(result).toMatchObject({
      data: expect.arrayContaining([
        expect.objectContaining({ apiId: 'list' }),
        expect.objectContaining({ apiId: 'detail' }),
      ]),
    });
    const contracts = await read!.execute({ apiIds: ['list', 'detail', 'missing'] }, signal);
    expect(contracts).toMatchObject({
      complete: true,
      data: [
        { request: { properties: { query: { properties: { page: { type: 'integer' } } } } } },
        { path: '/patients/{id}' },
        { missing: true },
      ],
    });
    expect(JSON.stringify({ summary, result, contracts })).not.toMatch(
      /private-token|baseUrl|\/test\/clinic/,
    );
    await expect(
      search!.execute({ query: '', projectId: 'project_other' }, signal),
    ).rejects.toThrow();
    expect(network).not.toHaveBeenCalled();
  } finally {
    network.mockRestore();
  }
});
it('checks the final dependency set, ignoring edits to other APIs and catalog metadata', () => {
  const initial = patientApi('project_test');
  const next = structuredClone(initial);
  next.revision++;
  next.operations.find((o) => o.apiId === 'detail')!.method = 'POST';
  expect(() => assertApiDependencies(initial, next, ['list'])).not.toThrow();
  next.operations.find((o) => o.apiId === 'list')!.requestSchema = {
    type: 'object',
    required: ['pageSize'],
  };
  expect(() => assertApiDependencies(initial, next, ['list'])).toThrow('API_CONTRACT_CHANGED');
  expect(() => assertApiDependencies(initial, next, ['login'])).not.toThrow();
  next.services.find((s) => s.serviceId === 'users')!.responsePolicy = { dataPath: 'payload' };
  expect(() => assertApiDependencies(initial, next, ['login'])).toThrow('API_CONTRACT_CHANGED');
});

it('checks required path, query and body bindings before an Agent submits its flow', () => {
  const ops = patientApi('project_test').operations;
  const detail = ops.find((o) => o.apiId === 'detail')!;
  expect(() => assertApiBindings(detail, { apiId: 'detail' }, '/detail')).toThrow('path.id');
  expect(() => assertApiBindings(detail, patientDetail, '/detail')).not.toThrow();
  const edit = ops.find((o) => o.apiId === 'edit')!;
  edit.requestSchema = {
    type: 'object',
    required: ['body'],
    properties: { query: { required: ['page'] }, body: { required: ['name'] } },
  };
  const request = { ...patientDetail, apiId: 'edit' };
  expect(() => assertApiBindings(edit, request, '/edit')).toThrow('query.page');
  const withPage = { ...request, queryParams: { page: { type: 'number' as const, value: 1 } } };
  expect(() => assertApiBindings(edit, withPage, '/edit')).toThrow('缺少必填参数 body');
  expect(() =>
    assertApiBindings(
      edit,
      { ...withPage, bodyFields: { name: { type: 'string', value: 'name' } } },
      '/edit',
    ),
  ).not.toThrow();
});
