import { randomUUID } from 'node:crypto';
import { it, expect } from 'vitest';
import { validate } from '@scalar/openapi-validator';
import {
  parseApiDocument,
  planImport,
  convertDocument,
  serializeDocument,
} from '@origamix/api-core';
import type { ApiExportRequest, ApiChangeRequest } from '@origamix/shared';
import { ApplicationDatabase } from '@/database/database';
import { ProjectRepository } from '@/projects/desktop/project-repository';
import { ProjectService } from '@/projects/desktop/project-service';
import { desktopApiStore } from '@/api-center/desktop-store';
import { createApiCenter } from '@/api-center/service';
import { patientSpec } from '../fixtures/api-center/pagination';

const source = () => {
  const spec = patientSpec(1);
  // The common subset has an object error envelope. A null-only schema is tested separately.
  for (const status of ['400', '401'] as const) {
    spec.paths['/patients'].get.responses[status].content[
      'application/json'
    ].schema.properties.data = { type: 'object' };
  }
  return {
    ...spec,
    components: {
      ...spec.components,
      securitySchemes: { session: { type: 'apiKey', in: 'header', name: 'X-Session' } },
    },
  };
};
const setup = async (finish: (fn: () => void) => void) => {
  const db = new ApplicationDatabase(':memory:');
  finish(() => db.close());
  const center = createApiCenter(
    desktopApiStore(db, new ProjectService(new ProjectRepository(db), 'unused')),
  );
  const { id: apiProjectId } = await center.create('门诊', randomUUID());
  const read = async () => (await center.read(apiProjectId)).project;
  const save = async (change: ApiChangeRequest) => {
    const review = await center.preview(change);
    await center.confirm(change, review.confirmation, randomUUID());
    return read();
  };
  const load = async (text: string, serviceId = 'main') =>
    save({
      kind: 'import',
      apiProjectId,
      revision: (await read()).revision,
      sourceName: '门诊',
      serviceId,
      text,
    });
  const options: ApiExportRequest = {
    apiProjectId,
    revision: 2,
    format: 'json',
    target: '3.2',
    addresses: false,
    examples: false,
    scenarios: false,
    merge: false,
  };
  return { apiProjectId, read, save, load, center, options };
};

for (const version of ['2.0', '3.0', '3.1', '3.2'] as const)
  for (const format of ['json', 'yaml'] as const) {
    it(
      'imports, edits, validates and reimports ' + version + ' ' + format,
      async ({ onTestFinished }) => {
        const { load, save, apiProjectId, center, options } = await setup(onTestFinished);
        const document = convertDocument(source(), { ...options, target: version }).document;
        const initial = await load(serializeDocument(document, format));
        const first = initial.services[0].operations[0];
        const definition = parseApiDocument(JSON.stringify(document)).operations.get(
          first.pointer,
        )!;
        const edited = structuredClone(document);
        edited.paths = { '/patients': { get: { ...definition.definition, summary: '新标题' } } };
        const updated = await save({
          kind: 'edit',
          apiProjectId,
          revision: 2,
          serviceId: 'main',
          name: '服务',
          text: JSON.stringify(edited),
          folders: ['门诊'],
          environments: [{ name: '测试', baseUrl: 'https://sample.invalid' }],
          moves: [{ operationKey: first.operationKey, folder: '门诊', pointer: first.pointer }],
          remove: [],
        });
        expect(updated.services[0].operations[0].operationKey).toBe(first.operationKey);
        for (const target of ['2.0', '3.0', '3.1', '3.2'] as const) {
          const [file] = (await center.export({ ...options, revision: 3, target, format })).files;
          const parsed = parseApiDocument(file.text);
          expect(validate(parsed.document).valid).toBe(true);
          expect(parsed.version.startsWith(target)).toBe(true);
          expect(parsed.operations.get(first.pointer)?.definition.summary).toBe('新标题');
          expect(parsed.modelPointers).toHaveLength(1);
          expect(file.text).not.toContain('sample.invalid');
          const id = (await center.create('副本', randomUUID())).id;
          const change = {
            kind: 'import',
            apiProjectId: id,
            revision: 1,
            serviceId: 'main',
            sourceName: '新来源',
            text: file.text,
          } as const;
          const review = await center.preview(change);
          expect(review.operations[0].responses.map((r) => r.status)).toEqual([
            '200',
            '400',
            '401',
          ]);
          await center.confirm(change, review.confirmation, randomUUID());
          expect((await center.read(id)).project.services[0].operations[0].operationKey).not.toBe(
            first.operationKey,
          );
        }
      },
    );
  }

it('isolates same-name services, recursive dependencies, source copies and optional scenarios', async ({
  onTestFinished,
}) => {
  const { center, apiProjectId, save, load, options } = await setup(onTestFinished);
  const spec = source();
  Object.assign(spec.components.schemas.Patient.properties, {
    next: { $ref: '#/components/schemas/Patient' },
  });
  const first = (await load(JSON.stringify(spec))).services[0];
  const op = first.operations[0];
  await center.editScenario({
    apiProjectId,
    operationKey: op.operationKey,
    serviceId: 'main',
    requestId: randomUUID(),
    contractDigest: op.contractDigest,
    value: { name: '故障', outcome: { kind: 'timeout' } },
  });
  const second = (await save({ kind: 'addService', apiProjectId, revision: 2, name: first.name }))
    .services[1];
  const project = await load(JSON.stringify(spec), second.serviceId);
  const other = project.services[1].operations[0];
  expect(other.operationKey).not.toBe(op.operationKey);
  expect((await center.export({ ...options, revision: 4 })).files).toHaveLength(2);
  await expect(center.export({ ...options, revision: 4, merge: true })).rejects.toThrow('冲突');
  const native = { ...options, revision: 4, target: 'native' as const };
  expect((await center.export(native)).files[0].text).not.toContain('故障');
  const file = (await center.export({ ...native, scenarios: true })).files[0];
  expect(file.text).not.toContain(apiProjectId);
  const id = (await center.create('另一个空间的副本', randomUUID())).id;
  const change = { kind: 'copy' as const, apiProjectId: id, revision: 1, text: file.text };
  const { confirmation } = await center.preview(change);
  await center.confirm(change, confirmation, randomUUID());
  const destination = (await center.read(id)).project.services[0];
  expect(destination.operations[0].operationKey).not.toBe(op.operationKey);
  expect(
    await center.scenarios({
      apiProjectId: id,
      serviceId: destination.serviceId,
      operationKey: destination.operations[0].operationKey,
    }),
  ).toMatchObject([{ name: '故障', valid: true }]);
});

it('preserves unmapped operations and local edits, asks before replacing a divergent source', async ({
  onTestFinished,
}) => {
  const { apiProjectId, load, save, center, read } = await setup(onTestFinished);
  const spec = source();
  Object.assign(spec.paths['/patients'].get, { operationId: 'list' });
  const first = (await load(JSON.stringify(spec))).services[0];
  const entry = first.operations[0];
  const renamed = { ...spec, paths: { '/people': spec.paths['/patients'] } };
  const second = (await load(JSON.stringify(renamed))).services[0];
  expect(second.operations[0].operationKey).toBe(entry.operationKey);
  const local = structuredClone(renamed);
  local.paths['/people'].get.summary = '本地编辑';
  const change: ApiChangeRequest = {
    kind: 'edit',
    apiProjectId,
    revision: 3,
    serviceId: 'main',
    folders: [],
    environments: [],
    moves: [],
    remove: [],
    name: '门诊',
    text: JSON.stringify(local),
  };
  const current = (await save(change)).services[0];
  expect((await planImport(current, JSON.stringify(renamed), '门诊')).rows[0].status).toBe(
    '保留本地',
  );
  renamed.paths['/people'].get.summary = '远程编辑';
  await expect(load(JSON.stringify(renamed))).rejects.toThrow('冲突');
  const partial = {
    ...renamed,
    paths: {
      '/broken': { get: { responses: { 200: { $ref: 'https://outside.invalid' } } } },
      '/valid': { get: { responses: { 204: { description: 'OK' } } } },
    },
  };
  const next = await load(JSON.stringify(partial));
  expect(next.services[0].operations).toHaveLength(2);
  expect(JSON.stringify(next)).toContain('本地编辑');
  await expect(
    center.preview({
      ...change,
      revision: 5,
      text: JSON.stringify({ ...spec, paths: {} }),
    }),
  ).rejects.toThrow('不能隐式删除');
  expect(await read()).toEqual(next);
});

it('blocks lossy downgrades and drops examples without dropping business properties', () => {
  const spec = source();
  Object.assign(spec.paths['/patients'].get.responses['200'], { description: '保留错误响应' });
  Object.assign(spec.components.schemas.Patient.properties, {
    example: { type: 'string' },
    servers: { type: 'string' },
  });
  Object.assign(spec.components.schemas.Patient, { example: { name: '样例甲' } });
  const options = { target: '3.0', examples: false, addresses: false } as const;
  const exported = convertDocument(spec, options);
  expect(JSON.stringify(exported.document)).not.toContain('样例甲');
  expect(JSON.stringify(exported.document)).toContain('"servers":{"type":"string"}');
  expect(exported.warnings).toContain('已移除示例');
  const query = { ...spec, paths: { '/patients': { query: spec.paths['/patients'].get } } };
  expect(() => convertDocument(query, options)).toThrow('3.2');
  expect(() => convertDocument(patientSpec(1), options)).toThrow('null');
  expect(() =>
    convertDocument(
      { ...source(), components: patientSpec(1).components },
      { ...options, target: '2.0' },
    ),
  ).toThrow('认证');
});

it('limits both spec and native imports by byte size before parsing', async ({
  onTestFinished,
}) => {
  const { center, apiProjectId, read } = await setup(onTestFinished);
  const input = { apiProjectId, revision: 1, text: '门诊'.repeat(180000) };
  await expect(center.preview({ ...input, kind: 'copy' })).rejects.toThrow('1 MiB');
  await expect(
    center.preview({ ...input, kind: 'import', serviceId: 'main', sourceName: '门诊' }),
  ).rejects.toThrow('1 MiB');
  expect((await read()).revision).toBe(1);
});

it('keeps a shared model intact when its other consumer is outside the import', async ({
  onTestFinished,
}) => {
  const { load, read } = await setup(onTestFinished);
  const spec = source();
  const archived = { ...spec.paths['/patients'].get, operationId: 'listArchived' };
  const initial = await load(
    JSON.stringify({
      ...spec,
      paths: { ...spec.paths, '/archived': { get: archived } },
    }),
  );

  spec.components.schemas.Patient.properties.id.type = 'integer';
  await expect(load(JSON.stringify(spec))).rejects.toThrow('共享定义会影响未选接口');
  expect(await read()).toEqual(initial);
});

it('locates an error-only media type change in the import review', async ({ onTestFinished }) => {
  const { load } = await setup(onTestFinished);
  const spec = source();
  const project = await load(JSON.stringify(spec));
  const error = spec.paths['/patients'].get.responses['400'];
  Object.assign(error, {
    content: { 'application/problem+json': error.content['application/json'] },
  });
  const { rows } = await planImport(project.services[0], JSON.stringify(spec), '门诊');
  expect(rows[0].status).toBe('更新');
  expect(rows[0].changes).toContainEqual({
    impact: 'call',
    pointer: '/paths/~1patients/get/responses/400/content/application~1problem+json',
  });
});
