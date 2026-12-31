import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { it, expect } from 'vitest';
import { isApiRequestReference, type MaterialPackage } from '@origamix/shared';
import { compileProjectApi, deliveryFiles } from '@/api-center/execution';
import { ApplicationDatabase } from '@/database/database';
import { ProjectRepository } from '@/projects/desktop/project-repository';
import { ProjectService } from '@/projects/desktop/project-service';
import { patientInstallation } from '../fixtures/api-center/delivery';
import { compileInstallation } from '@origamix/api-core';
import { patientDetail, patientServices } from '../fixtures/patients';

it('resolves only retained project copies and serializes API updates across reopen', async ({
  onTestFinished,
}) => {
  const root = await mkdtemp(join(tmpdir(), 'om-assets-'));
  const database = new ApplicationDatabase(':memory:');
  onTestFinished(async () => {
    database.close();
    await rm(root, { recursive: true, force: true });
  });
  const open = () =>
    new ProjectService(
      new ProjectRepository(database),
      fileURLToPath(new URL('../../../template', import.meta.url)),
    );
  const service = open();
  const create = async (code: string) => {
    service.registerGrant(code, root);
    return service.createProject({ name: code, code, directoryGrantId: code });
  };
  const a = await create('clinic');
  const b = await create('blank');
  const input = await patientInstallation(a.id);
  expect(await service.getProjectApi(b.id)).toBeUndefined();
  const widget: MaterialPackage = {
    name: 'patient-selector',
    version: '1.0.0',
    kind: 'umd',
    source: 'fixture',
    settings: '{}',
    title: '患者选择器',
    description: '',
  };
  await service.installMaterial(a.id, widget);
  const request = {
    projectId: a.id,
    apiIds: ['detail'],
    materials: [{ name: widget.name, version: widget.version }],
  };
  await expect(service.getProjectApi('project_missing')).rejects.toThrow('不可用');
  await expect(service.resolveAssets(request)).rejects.toThrow('API 不存在');
  await expect(service.resolveAssets({ ...request, projectId: b.id, apiIds: [] })).rejects.toThrow(
    '物料不存在',
  );
  const install = () =>
    service.withApiInstallation(a.id, true, async (file) => {
      if (file.baseline) throw new Error('already installed');
      return file.save(JSON.stringify({ snapshot: input, history: [] }), () => {});
    });
  const results = await Promise.allSettled([install(), install()]);
  expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  const reopened = open();
  reopened.registerGrant('again', a.path);
  await reopened.openProject({ directoryGrantId: 'again' });
  const current = await reopened.getProjectApi(a.id);
  expect(current?.snapshot).toEqual(input);
  expect(await reopened.resolveAssets(request)).toMatchObject({
    revision: 1,
    services: [{ serviceId: 'clinic' }],
    operations: [{ path: '/patients/{id}' }],
    materials: [widget],
  });
  const outside = join(root, 'outside.json');
  await writeFile(outside, '{}');
  await symlink(outside, join(b.path, '.origamix', 'api-installation.json'));
  await expect(reopened.getProjectApi(b.id)).rejects.toThrow('符号链接');
  expect(await readFile(outside, 'utf8')).toBe('{}');
});

it('keeps bindings separate and rejects credential-bearing endpoints', async () => {
  const catalog = await patientInstallation('project_clinic');
  expect(isApiRequestReference(patientDetail)).toBe(true);
  expect(
    isApiRequestReference({
      ...patientDetail,
      bodyFields: {},
      bodyParams: { type: 'string', value: 'duplicate' },
    }),
  ).toBe(false);
  expect(isApiRequestReference({ ...patientDetail, method: 'GET', path: '/patients' })).toBe(false);
  catalog.services[0]!.endpoints[0]!.baseUrl = 'https://user:secret@example.invalid';
  await expect(compileInstallation(catalog)).rejects.toThrow();
});

it('exercises both synthetic service contracts without network or persistent patient data', async () => {
  const { users, clinic } = patientServices();
  const {
    manifest: { operations },
  } = await compileInstallation(await patientInstallation('project_fixture'));
  let token = '';
  const send = async (apiId: string, id = '', body?: object) => {
    const op = operations.find((o) => o.apiId === apiId)!;
    const call = op.serviceId === 'users' ? users : clinic;
    const response = await call(
      new Request('https://example.invalid' + op.path.replace('{id}', id), {
        method: op.method,
        headers: { authorization: 'Bearer ' + token },
        body: JSON.stringify(body),
      }),
    );
    return { status: response.status, data: (await response.json()).data };
  };
  expect((await send('list')).status).toBe(401);
  token = (await send('login', '', { user: 'alice' })).data.token;
  expect((await send('me')).data.user).toBe('alice');
  expect((await send('list')).data.total).toBe(2);
  const { id } = (await send('create', '', { name: '样例丙' })).data;
  await send('edit', id, { name: '样例丁' });
  expect((await send('detail', id)).data.name).toBe('样例丁');
  await send('remove', id);
  expect((await send('detail', id)).status).toBe(404);
});

it('limits each delivery file by UTF-8 bytes and excludes preview addresses', async () => {
  const snapshot = await patientInstallation('project_clinic');
  snapshot.services[0].endpoints.push({ environmentId: 'preview', baseUrl: '/private-test' });
  const api = (await compileProjectApi(snapshot))!;
  for (const file of deliveryFiles(api)) expect(file.text).not.toContain('/private-test');

  const oversized = '医'.repeat(700_000);
  api.operations[0].path = oversized;
  expect(() => deliveryFiles(api)).toThrow('origamix.requests.json 超过 2 MiB');
  snapshot.services[0].name = oversized;
  expect(() => deliveryFiles(api)).toThrow('origamix.contracts.json 超过 2 MiB');
});
