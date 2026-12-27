import { expect, it } from 'vitest';
import { withActor } from '@/actor';
import { createApiCatalog } from '@/projects/shared/api-catalog';
import { parseApiSpec } from '@/projects/shared/api-import';
import { reviewApi } from '@/projects/shared/api-review';
import type { ProjectManifest } from '@origamix/shared';
import { patientApi } from '../fixtures/patients';

it('imports Swagger 2 path variables, body and local response definitions from YAML', () => {
  const result = parseApiSpec(`
swagger: '2.0'
paths:
  /patients/{id}:
    parameters:
      - name: id
        in: path
        type: integer
    put:
      tags: [患者]
      operationId: edit
      parameters:
        - in: body
          name: patient
          required: true
          schema: { $ref: '#/definitions/Patient' }
      responses:
        200:
          schema: { $ref: '#/definitions/Patient' }
definitions:
  Patient:
    type: object
    required: [name]
    properties:
      name: { type: string }
`);
  expect(result.failures).toEqual([]);
  expect(result.operations[0]).toMatchObject({
    path: '/patients/{id}',
    operationId: 'edit',
    tags: ['患者'],
    requestSchema: {
      properties: {
        path: { required: ['id'], properties: { id: { type: 'integer' } } },
        body: { required: ['name'] },
      },
    },
    responseSchema: { properties: { name: { type: 'string' } } },
  });
});

it.each(['3.0.3', '3.1.0'])(
  'imports %s JSON and isolates malformed, recursive and external entries',
  (openapi) => {
    const response = (ref: string) => ({
      get: { responses: { 200: { content: { 'application/json': { schema: { $ref: ref } } } } } },
    });
    const data = parseApiSpec(
      JSON.stringify({
        openapi,
        components: {
          schemas: {
            'patient/detail': { type: 'array', items: { type: 'string', unknown: true } },
            recursive: {
              type: 'object',
              properties: { child: { $ref: '#/components/schemas/recursive' } },
            },
          },
        },
        paths: {
          '/patients/{id}': response('#/components/schemas/patient~1detail'),
          '/remote': response('https://example.com/ref'),
          '/missing': response('#/unknown'),
          '/loop': response('#/components/schemas/recursive'),
          '/invalid': { post: null },
          '/upload': {
            post: {
              requestBody: {
                required: true,
                content: { 'application/json': { schema: { type: 'object' } } },
              },
              responses: { 204: { description: 'ok' } },
            },
          },
        },
      }),
    );
    expect(data.operations).toHaveLength(2);
    expect(data.operations[0]?.responseSchema).toEqual({
      type: 'array',
      items: { type: 'string' },
    });
    expect(data.operations[1]?.requestSchema).toMatchObject({
      required: ['body'],
      properties: { body: { type: 'object' } },
    });
    expect(data.warnings.join()).toContain('unknown');
    expect(data.warnings.join()).toContain('路径参数 id');
    expect(data.failures.join()).toMatch(/外部引用.*不存在.*循环引用.*未知结构/);
  },
);
it('separates preferences by actor without changing shared environments', async () => {
  const doc = patientApi('project_demo');
  const catalog = createApiCatalog(async () => doc);
  const load = (subject: string) => withActor({ subject }, () => catalog.load(doc.projectId));
  const a = await load('alice');
  const b = await load('bob');
  expect(a.preferenceKey).not.toBe(b.preferenceKey);
  expect(a).toEqual(await load('alice'));
  expect(a.document).toEqual(b.document);
});
it('blocks removal for authentication dependencies and active jobs, and invalidates stale reviews', async () => {
  const doc = patientApi('project_demo');
  const manifest = {
    pages: [],
    application: {
      auth: { login: { apiId: 'detail' } },
      onInit: {
        flow: {
          nodes: {
            prepare: { type: 'interfaceRequest', props: { apiId: 'detail' } },
            other: { type: 'customJS', props: { apiId: 'detail' } },
          },
        },
      },
    },
  } as unknown as ProjectManifest;
  const next = { ...doc, operations: doc.operations.filter((o) => o.apiId !== 'detail') };
  const none = () => {
    throw new Error('unexpected page');
  };
  const review = await reviewApi(manifest, doc, next, false, none);
  expect(review.impacts).toEqual([
    { apiId: 'detail', location: '应用认证.login.apiId', blocked: true },
    { apiId: 'detail', location: '应用初始化 / 节点 prepare', blocked: true },
  ]);
  await expect(reviewApi(manifest, doc, next, false, none, review)).rejects.toThrow('应用认证');
  await expect(reviewApi(manifest, doc, doc, true, none, {})).rejects.toThrow('Agent');
  await expect(reviewApi(manifest, doc, doc, false, none, review)).rejects.toThrow('重新核对');
});
