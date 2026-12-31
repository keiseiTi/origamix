import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { it, expect } from 'vitest';
import type { ApiChangeRequest } from '@origamix/shared';
import { compileInstallation } from '@origamix/api-core';
import { ApplicationDatabase } from '@/database/database';
import { createProjectApplyService, ProjectService } from '@/projects/desktop/project-service';
import { ProjectRepository } from '@/projects/desktop/project-repository';
import { deliveryFiles } from '@/api-center/execution';
import { desktopApiStore } from '@/api-center/desktop-store';
import { createApiCenter } from '@/api-center/service';
import {
  getWorkingSchemaState,
  saveWorkingRevision,
  restoreRevisionToWorking,
} from '@/schema/schema-service';
import { retainWorkingFixture } from '../helpers/retain-working-fixture';
import { patientSpec } from '../fixtures/api-center/pagination';

it('reviews the actual references, upgrades A independently, restores a retained page and protects applied files', async ({
  onTestFinished,
}) => {
  const root = await mkdtemp(join(tmpdir(), 'om-upgrade-'));
  const db = new ApplicationDatabase(':memory:');
  onTestFinished(async () => {
    db.close();
    await rm(root, { recursive: true, force: true });
  });
  const repository = new ProjectRepository(db);
  const projects = new ProjectService(
    repository,
    fileURLToPath(new URL('../../../template', import.meta.url)),
  );
  const create = (code: string) => {
    projects.registerGrant(code, root);
    return projects.createProject({ name: code, code, directoryGrantId: code });
  };
  const a = await create('clinic');
  const b = await create('portal');
  const center = createApiCenter(desktopApiStore(db, projects));
  const { id: apiProjectId } = await center.create('门诊', randomUUID());
  const save = async (change: ApiChangeRequest) => {
    const preview = await center.preview(change);
    return center.confirm(change, preview.confirmation, randomUUID());
  };
  const publish = (revision: number, spec: unknown) =>
    save({
      kind: 'import',
      apiProjectId,
      revision,
      serviceId: 'main',
      sourceName: 'clinic',
      text: JSON.stringify(spec),
    });
  const spec = patientSpec(1);
  await publish(1, spec);
  const { operationKey } = (await center.read(apiProjectId)).project.services[0].operations[0];
  for (const project of [a, b])
    await save({
      kind: 'install',
      projectId: project.id,
      apiProjectId,
      revision: 2,
      installedRevision: 0,
      operationKeys: [operationKey],
      baseUrl: '/clinic',
      responsePolicy: { dataPath: '/data' },
    });
  const first = (await center.installed(a.id))!;
  const independent = await center.installed(b.id);
  const { serviceId, operations } = first.services[0];
  const { apiId } = operations[0];
  const page = await projects.createPage(a.id, { name: '患者', slug: 'patients' });
  const ref = {
    projectPath: a.path,
    pageId: page.id,
    slug: page.slug,
    relativePath: page.relativePath,
  };
  const initial = await getWorkingSchemaState(ref);
  const edit = async (id: string, query: string) => {
    const { schema, workingVersion } = await getWorkingSchemaState(ref);
    schema.flows.query = {
      startId: 'start',
      nodes: {
        start: { id: 'start', type: 'start', props: {}, prev: [], next: ['list'] },
        list: {
          id: 'list',
          type: 'interfaceRequest',
          prev: ['start'],
          next: [],
          props: { apiId: id, queryParams: { [query]: { type: 'number', value: 1 } } },
        },
      },
    };
    schema.bindElements = [{ id: schema.layout.root, event: 'init', flowId: 'query' }];
    return retainWorkingFixture(ref, { schema, baseWorkingVersion: workingVersion });
  };
  const params = spec.paths['/patients'].get.parameters;
  await publish(2, {
    ...spec,
    paths: {
      '/patients': {
        get: {
          ...spec.paths['/patients'].get,
          parameters: [...params, { name: 'limit', in: 'query', schema: { type: 'integer' } }],
        },
      },
    },
  });
  const upgrade = {
    kind: 'upgrade',
    mode: 'replace',
    projectId: a.id,
    apiProjectId,
    serviceId,
    revision: 3,
    installedRevision: 1,
    baseUrl: '/clinic',
    auth: 'none',
  } as const;
  const stale = await center.preview(upgrade);
  const draft = await edit(apiId, 'page');
  await expect(center.confirm(upgrade, stale.confirmation, randomUUID())).rejects.toThrow(
    '预览已变化',
  );
  const saved = await saveWorkingRevision(ref, draft.workingVersion);
  await save(upgrade);
  const current = (await center.installed(a.id))!;
  expect(current.services[0].operations[0].apiId).toBe(apiId);
  const apply = () =>
    createProjectApplyService(repository).apply(a.id, page.id, {
      expectedRevisionId: saved.revisionId,
      expectedWorkingVersion: saved.workingVersion,
      clientRequestId: 'apply_patient_api',
    });
  const calls = (await projects.getProjectApi(a.id))!;
  const [contracts, requests] = deliveryFiles(calls);
  const firstFile = join(a.path, contracts.path);
  const external = join(a.path, requests.path);

  // Check both targets before touching either file, even on the first Apply.
  await writeFile(external, '{}');
  await expect(apply()).rejects.toThrow('外部修改');
  await expect(readFile(firstFile)).rejects.toMatchObject({ code: 'ENOENT' });
  await rm(external);

  // Resume after an interruption between publishing the two files.
  await writeFile(firstFile, contracts.text);
  await apply();
  expect(await readFile(external, 'utf8')).toBe(requests.text);
  await apply();
  const refs = await center.references(a.id, current.snapshotId);
  expect(
    refs
      .filter((r) => r.apiId === apiId)
      .map((r) => r.scope)
      .sort(),
  ).toEqual(['applied', 'revision', 'working']);
  const wire = await readFile(external, 'utf8');
  await writeFile(external, '{}');
  await expect(apply()).rejects.toThrow();
  expect(await readFile(external, 'utf8')).toBe('{}');
  await writeFile(external, wire);

  await publish(3, patientSpec(2));
  const breaking = { ...upgrade, installedRevision: 2, revision: 4 };
  const blocked = await center.preview(breaking);
  expect(blocked.blocked).toContain('节点 list');
  expect(blocked.warnings.join()).toContain('records');
  await expect(center.confirm(breaking, blocked.confirmation, randomUUID())).rejects.toThrow(
    '并存',
  );
  await save({ ...breaking, mode: 'parallel' });
  const both = (await center.installed(a.id))!;
  const newId = both.services[1].operations[0].apiId;
  expect(newId).not.toBe(apiId);
  const { bindings } = await compileInstallation(both);
  expect(bindings.operations.map((o) => o.parameters[0].name)).toEqual(['page', 'pageNumber']);
  expect(await center.installed(b.id)).toEqual(independent);
  const repaired = await edit(newId, 'pageNumber');
  const latest = await saveWorkingRevision(ref, repaired.workingVersion);
  const remove = { kind: 'remove', projectId: a.id, serviceId, installedRevision: 3 } as const;
  const removal = await center.preview(remove);
  expect(removal.warnings.join()).toContain(saved.revisionId);
  await expect(center.confirm(remove, removal.confirmation, randomUUID())).rejects.toThrow(
    '历史版本',
  );
  const restored = await restoreRevisionToWorking(ref, saved.revisionId, latest.workingVersion);
  expect(restored.schema.flows.query.nodes.list.props.apiId).toBe(apiId);
  expect(restored.revisionId).toBe(latest.revisionId);
  expect(restored.workingVersion).toBeGreaterThan(initial.workingVersion);
  expect(await center.installed(a.id)).toEqual(both);
});
