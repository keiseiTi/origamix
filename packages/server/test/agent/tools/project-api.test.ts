import { it, expect, vi } from 'vitest';
import { patientDetail } from '../../fixtures/patients';
import { projectApiTools } from '@/agent/tools/project-api';
import { apiCallIssue } from '@origamix/shared';
import { compileProjectApi, summarizeApi, agentBindings } from '@/api-center/execution';
import { compileInstallation } from '@origamix/api-core';
import { patientInstallation } from '../../fixtures/api-center/delivery';
import { assertApiDependencies, apiDependencies } from '@/schema/validation/schema-validation';

it('searches only the current catalog and reads patient contracts without sending traffic', async () => {
  const snapshot = await installation();
  snapshot.services[1].document['x-example'] = { token: 'private-token' };
  const catalog = await compileProjectApi(snapshot);
  const [search, read] = projectApiTools(await agentBindings(snapshot));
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
        {
          parameters: [{ in: 'query', name: 'page', type: 'integer' }],
          responses: [
            { fields: expect.arrayContaining([expect.objectContaining({ path: '/records' })]) },
          ],
        },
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
const installation = () => patientInstallation('project_test');

it('checks only referenced contracts and their service policies', async () => {
  const snapshot = await installation();
  const initial = apiDependencies(snapshot);
  const check = (id: string) => assertApiDependencies(initial, apiDependencies(snapshot), [id]);
  snapshot.revision++;
  snapshot.services
    .flatMap((s) => s.operations)
    .find((op) => op.apiId === 'detail')!.contractDigest = 'a'.repeat(64);
  expect(() => check('list')).not.toThrow();
  expect(() => check('detail')).toThrow('API_CONTRACT_CHANGED');
  snapshot.services.find((s) => s.serviceId === 'users')!.responsePolicy = { dataPath: '/payload' };
  expect(() => check('login')).toThrow('API_CONTRACT_CHANGED');
  expect(() => check('list')).not.toThrow();
});

it('checks required path, query and body bindings before an Agent submits its flow', async () => {
  const { bindings } = await compileInstallation(await installation());
  const check = (props: unknown) =>
    apiCallIssue(props, { scope: 'page', flowId: 'flow', nodeId: 'call' }, bindings);
  expect(check({ apiId: 'detail' })?.pointer).toContain('pathParams');
  expect(check(patientDetail)).toBeNull();
  const edit = bindings.operations.find((op) => op.apiId === 'edit')!;
  edit.parameters.push({ in: 'query', name: 'page', type: 'integer', required: true });
  const request = { ...patientDetail, apiId: 'edit' };
  expect(check(request)?.pointer).toContain('queryParams');
  const withPage = { ...request, queryParams: { page: { type: 'number', value: 1 } } };
  expect(check(withPage)?.code).toBe('MISSING_INPUT');
  expect(
    check({ ...withPage, bodyFields: { name: { type: 'string', value: 'name' } } }),
  ).toBeNull();
});
