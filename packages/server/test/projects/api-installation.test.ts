import { mkdtemp, rm, writeFile, readFile, symlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { it, expect } from 'vitest';
import {
  defaultApplicationConfig,
  initializationDocument,
  type ApiChangeRequest,
} from '@origamix/shared';
import { ApplicationDatabase } from '@/database/database';
import { apiInstallationIndex } from '@/database/schema';
import { ProjectService } from '@/projects/desktop/project-service';
import { ProjectRepository } from '@/projects/desktop/project-repository';
import { desktopApiStore } from '@/api-center/desktop-store';
import { createApiCenter } from '@/api-center/service';
import { patientSpec } from '../fixtures/api-center/pagination';

it('installs different operations in two applications, recovers receipts and detaches without the source', async ({
  onTestFinished,
}) => {
  const root = await mkdtemp(join(tmpdir(), 'origamix-install-'));
  const file = join(root, 'library.sqlite');
  let db = new ApplicationDatabase(file);
  onTestFinished(async () => {
    db.close();
    await rm(root, { recursive: true, force: true });
  });
  const open = () =>
    new ProjectService(
      new ProjectRepository(db),
      fileURLToPath(new URL('../../../template', import.meta.url)),
    );
  const projects = open();
  const center = createApiCenter(desktopApiStore(db, projects));
  const requestId = randomUUID();
  const created = await center.create('门诊', requestId);
  expect(await center.create('门诊', requestId)).toEqual(created);
  await expect(center.create('其他', requestId)).rejects.toMatchObject({ statusCode: 409 });
  const apiProjectId = created.id;
  const initial = await center.read(apiProjectId);
  expect(initial.project.services[0].operations).toEqual([]);
  const patients = patientSpec(1);
  const spec = {
    ...patients,
    paths: {
      ...patients.paths,
      '/health': { get: { responses: { '204': { description: '正常' } } } },
    },
  };
  const change = {
    kind: 'import',
    serviceId: 'main',
    sourceName: 'patients',
    apiProjectId,
    revision: 1,
    text: JSON.stringify(spec),
  } as const;
  const preview = await center.preview(change);
  expect(preview.operations).toHaveLength(2);
  await expect(
    center.confirm(
      { ...change, text: JSON.stringify(patients) },
      preview.confirmation,
      randomUUID(),
    ),
  ).rejects.toMatchObject({ statusCode: 409 });
  const submit = () => center.confirm(change, preview.confirmation, randomUUID());
  const race = await Promise.allSettled([submit(), submit()]);
  expect(race.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  const { project } = await center.read(apiProjectId);
  expect(project.revision).toBe(2);
  const [list, health] = project.services[0].operations;
  const create = async (code: string) => {
    projects.registerGrant(code, root);
    return projects.createProject({ name: code, code, directoryGrantId: code });
  };
  const a = await create('clinic');
  const b = await create('portal');
  const install = (projectId: string, operationKey: string): ApiChangeRequest => ({
    kind: 'install',
    projectId,
    apiProjectId,
    revision: 2,
    installedRevision: 0,
    operationKeys: [operationKey],
    baseUrl: '/backend',
  });
  const save = async (change: ApiChangeRequest) => {
    const { confirmation } = await center.preview(change);
    return center.confirm(change, confirmation, randomUUID());
  };
  const stale = await center.preview(install(a.id, health.operationKey));
  const receipt = await save(install(a.id, list.operationKey));
  await expect(
    center.confirm(install(a.id, health.operationKey), stale.confirmation, randomUUID()),
  ).rejects.toMatchObject({ statusCode: 409 });
  await save(install(b.id, health.operationKey));
  const first = (await center.installed(a.id))!;
  const second = (await center.installed(b.id))!;
  expect(Object.keys(first.services[0].document.paths!)).toEqual(['/patients']);
  expect(first.services[0].models).toHaveLength(1);
  expect(second.services[0].models).toEqual([]);

  const application = defaultApplicationConfig();
  const flow = initializationDocument().flows.onInit!;
  const healthApiId = second.services[0].operations[0].apiId;
  flow.nodes.start.next = ['health'];
  flow.nodes.health = {
    id: 'health',
    type: 'interfaceRequest',
    prev: ['start'],
    next: [],
    props: { apiId: healthApiId },
  };
  application.onInit = { flow, positions: [{ id: 'health', x: 540, y: 160 }] };
  await projects.updateSettings({ projectId: b.id, application });
  expect(await center.references(b.id, second.snapshotId)).toMatchObject([
    { scope: 'initialization', apiId: healthApiId, nodeId: 'health' },
  ]);
  const inUse = await center.preview({
    kind: 'remove',
    projectId: b.id,
    serviceId: second.services[0].serviceId,
    installedRevision: 1,
  });
  expect(inUse.blocked).toContain('应用配置');

  expect(JSON.stringify(second)).not.toContain('Patient');
  expect(first.services[0].operations[0].apiId).not.toBe(second.services[0].operations[0].apiId);
  const scope = {
    apiProjectId,
    serviceId: project.services[0].serviceId,
    operationKey: list.operationKey,
  };
  const previewScope = {
    ...scope,
    application: {
      projectId: a.id,
      snapshotId: first.snapshotId,
      apiId: first.services[0].operations[0].apiId,
    },
  };
  const edit = {
    ...scope,
    contractDigest: list.contractDigest,
    requestId: randomUUID(),
    value: {
      name: '空列表',
      outcome: {
        kind: 'response' as const,
        status: 200,
        mediaType: 'application/json',
        body: JSON.stringify({ data: { records: [], total: 0 } }),
      },
    },
  };
  for (const data of [
    { records: [], total: 'invalid' },
    { records: [{ name: '张三', id: 7 }], total: 1 },
    { records: [], total: 0, token: 'secret' },
  ]) {
    await expect(
      center.editScenario({
        ...edit,
        value: {
          ...edit.value,
          outcome: { ...edit.value.outcome, body: JSON.stringify({ data }) },
        },
      }),
    ).rejects.toMatchObject({ statusCode: 422 });
  }
  const saved = await center.editScenario(edit);
  expect(await center.editScenario(edit)).toEqual(saved);
  const target = { scenarioId: saved.id, revision: 1 };
  expect(await center.scenario({ ...previewScope, ...target })).toMatchObject(edit.value);
  await expect(
    center.scenarios({
      ...previewScope,
      application: { ...previewScope.application, projectId: b.id },
    }),
  ).rejects.toMatchObject({ statusCode: 409 });
  const update = {
    ...edit,
    target,
    value: { name: '超时', outcome: { kind: 'timeout' as const } },
  };
  await center.editScenario({ ...update, requestId: randomUUID() });
  await expect(center.editScenario({ ...update, requestId: randomUUID() })).rejects.toMatchObject({
    statusCode: 409,
  });
  expect(await center.installed(a.id)).toEqual(first);
  expect((await center.read(apiProjectId)).project.revision).toBe(2);
  const next = { ...spec, paths: { ...spec.paths, ...patientSpec(2).paths } };
  await save({ ...change, revision: 2, text: JSON.stringify(next) });
  expect(await center.scenarios(scope)).toMatchObject([
    { name: '超时', valid: false, revision: 2 },
  ]);
  await expect(center.scenario({ ...previewScope, ...target, revision: 2 })).rejects.toMatchObject({
    statusCode: 409,
  });
  const latest = (await center.read(apiProjectId)).project.services[0].operations[0];
  await center.editScenario({
    ...edit,
    requestId: randomUUID(),
    contractDigest: latest.contractDigest,
    target: { ...target, revision: 2 },
    value: null,
  });
  expect(await center.scenarios(scope)).toEqual([]);
  await save({ kind: 'archive', apiProjectId, revision: 3 });
  await expect(
    center.preview({
      ...install(b.id, list.operationKey),
      installedRevision: 1,
    } as ApiChangeRequest),
  ).rejects.toMatchObject({ statusCode: 409 });
  db.orm.delete(apiInstallationIndex).run();
  db.close();
  db = new ApplicationDatabase(file);
  const resumed = createApiCenter(desktopApiStore(db, open()));
  expect(await resumed.receipt({ projectId: a.id }, receipt.requestId)).toEqual(receipt);
  expect(db.orm.select().from(apiInstallationIndex).all()[0].sources).toContain(apiProjectId);
  const detach = {
    kind: 'detach',
    projectId: a.id,
    installedRevision: 1,
    serviceId: first.services[0].serviceId,
  } as const;
  const review = await resumed.preview(detach);
  await resumed.confirm(detach, review.confirmation, randomUUID());
  const copy = await resumed.installed(a.id);
  expect(copy?.services[0].source).toBeUndefined();
  expect(copy?.services[0].operations).toEqual(first.services[0].operations);
  expect(await resumed.installed(b.id)).toEqual(second);
  const remove = { ...detach, kind: 'remove', installedRevision: 2 } as const;
  const cleanup = await resumed.preview(remove);
  await resumed.confirm(remove, cleanup.confirmation, randomUUID());
  expect(await resumed.installed(a.id)).toMatchObject({ services: [], revision: 3 });
  expect(await resumed.installed(b.id)).toEqual(second);

  const path = join(b.path, '.origamix', 'api-installation.json');
  await writeFile(path, '{"version":0}');
  await expect(resumed.installed(b.id)).rejects.toMatchObject({ statusCode: 422 });
  expect(await readFile(path, 'utf8')).toBe('{"version":0}');
  await rm(path);
  await symlink(file, path);
  await expect(resumed.installed(b.id)).rejects.toMatchObject({ statusCode: 422 });
});
