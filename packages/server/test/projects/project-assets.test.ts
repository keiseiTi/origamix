import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { it, expect } from 'vitest';
import {
  emptyProjectApi,
  isApiRequestReference,
  isProjectApiDocument,
  type MaterialPackage,
} from '@origamix/shared';
import { ApplicationDatabase } from '@/database/database';
import { ProjectRepository } from '@/projects/desktop/project-repository';
import { ProjectService } from '@/projects/desktop/project-service';
import { patientApi, patientDetail, patientServices } from '../fixtures/patients';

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
  const interrupted = await create('interrupted');
  const first = await service.updateProjectApi(interrupted.id, patientApi(interrupted.id));
  // Simulate termination after publishing the target but before updating api-baseline.
  const published = join(interrupted.path, 'origamix.api.json');
  await writeFile(published, await readFile(join(interrupted.path, '.origamix', 'api.json')));
  const resumed = open();
  const next = await resumed.updateProjectApi(interrupted.id, first);
  await expect(resumed.applyProjectApi(interrupted.id, next.revision)).resolves.toEqual(next);
  expect(JSON.parse(await readFile(published, 'utf8'))).toEqual(next);
  expect(await service.getProjectApi(b.id)).toEqual(emptyProjectApi(b.id));
  const input = patientApi(a.id);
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
  await expect(service.updateProjectApi(b.id, input)).rejects.toThrow('归属');
  await expect(service.getProjectApi('project_missing')).rejects.toThrow('不可用');
  await expect(service.resolveAssets(request)).rejects.toThrow('API 不存在');
  await expect(service.resolveAssets({ ...request, projectId: b.id, apiIds: [] })).rejects.toThrow(
    '物料不存在',
  );
  const results = await Promise.allSettled([
    service.updateProjectApi(a.id, input),
    service.updateProjectApi(a.id, input),
  ]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.find((r) => r.status === 'rejected')?.reason).toMatchObject({ statusCode: 409 });
  const reopened = open();
  reopened.registerGrant('again', a.path);
  await reopened.openProject({ directoryGrantId: 'again' });
  const current = await reopened.getProjectApi(a.id);
  expect(current).toEqual({ ...input, revision: 1 });
  expect(await reopened.resolveAssets(request)).toMatchObject({
    revision: 1,
    services: [{ serviceId: 'clinic' }],
    operations: [{ path: '/patients/{id}' }],
    materials: [widget],
  });
  await expect(
    reopened.updateProjectApi(a.id, {
      ...current,
      operations: [...current.operations, current.operations[0]!],
    }),
  ).rejects.toThrow('重名');
  expect((await reopened.updateProjectApi(a.id, current)).revision).toBe(2);
  await expect(readFile(join(a.path, 'origamix.api.json'))).rejects.toMatchObject({
    code: 'ENOENT',
  });
  const target = join(a.path, 'origamix.api.json');
  await expect(reopened.applyProjectApi(a.id, 1)).rejects.toThrow('修订号');
  const applied = await reopened.applyProjectApi(a.id, 2);
  expect(JSON.parse(await readFile(target, 'utf8'))).toEqual(applied);
  expect(await reopened.applyProjectApi(a.id, 2)).toEqual(applied);
  await reopened.updateProjectApi(a.id, applied);
  await writeFile(target, 'external');
  await expect(reopened.applyProjectApi(a.id, 3)).rejects.toThrow('外部修改');
  expect(await readFile(target, 'utf8')).toBe('external');
  const outside = join(root, 'outside.json');
  await writeFile(outside, '{}');
  await symlink(outside, join(b.path, '.origamix', 'api.json'));
  await expect(reopened.updateProjectApi(b.id, patientApi(b.id))).rejects.toThrow('符号链接');
  expect(await readFile(outside, 'utf8')).toBe('{}');
});

it('keeps bindings separate and rejects ambiguous routes or credential-bearing endpoints', () => {
  const catalog = patientApi('project_clinic');
  expect(isApiRequestReference(patientDetail)).toBe(true);
  expect(
    isApiRequestReference({
      ...patientDetail,
      bodyFields: {},
      bodyParams: { type: 'string', value: 'duplicate' },
    }),
  ).toBe(false);
  expect(isApiRequestReference({ ...patientDetail, method: 'GET', path: '/patients' })).toBe(false);
  const alias = {
    ...catalog.operations[3]!,
    apiId: 'other',
    name: '另一个详情',
    path: '/patients/{other}',
  };
  catalog.operations.push(alias);
  expect(isProjectApiDocument(catalog)).toBe(false);
  alias.serviceId = 'users';
  expect(isProjectApiDocument(catalog)).toBe(true);
  catalog.services[0]!.endpoints[0]!.baseUrl = 'https://user:secret@example.invalid';
  expect(isProjectApiDocument(catalog)).toBe(false);
});

it('exercises both synthetic service contracts without network or persistent patient data', async () => {
  const { users, clinic } = patientServices();
  const operations = patientApi('project_fixture').operations;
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
