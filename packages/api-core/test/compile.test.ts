import { expect, it } from 'vitest';
import {
  checkApiBindings,
  compareApiSnapshots,
  compileApiSnapshot,
  inspectApiDocument,
  parseApiDocument,
  type ApiDraft,
  type ApiHost,
} from '../src/index.ts';

const target = {
  methods: ['GET', 'POST'],
  encodings: ['json', 'form', 'multipart'],
  queryString: false,
} as const;
const host: ApiHost = {
  debug: { ...target, methods: ['GET', 'POST', 'QUERY'], queryString: true },
  execute: target,
};

// Simulate the caller selecting every discovered operation and assigning stable IDs.
const compile = (document: Record<string, unknown>) => {
  const { operations, modelPointers } = inspectApiDocument(document);
  const draft: ApiDraft = {
    version: 1,
    projectId: 'project_demo',
    snapshotId: 'demo',
    revision: 1,
    services: [
      {
        serviceId: 'clinic',
        name: '门诊',
        auth: 'none',
        endpoints: [{ environmentId: 'test', baseUrl: '/api' }],
        responsePolicy: {},
        document,
        models: modelPointers.map((pointer) => ({
          pointer,
          modelId: pointer.split('/').pop()!,
          revision: 1,
        })),
        operations: [...operations.keys()].map((pointer, i) => ({
          pointer,
          revision: 1,
          operationKey: 'op' + i,
          apiId: 'api' + i,
        })),
      },
    ],
  };
  return compileApiSnapshot(draft, host);
};

const json = (schema: unknown) => ({ content: { 'application/json': { schema } } });
const empty = { responses: { '204': { description: '完成' } } };
const ref = (name: string) => ({ $ref: '#/components/schemas/' + name });
const patient = () => ({
  openapi: '3.2.1',
  servers: [{ url: 'https://example.invalid' }],
  components: {
    schemas: {
      Patient: {
        type: 'object',
        properties: { description: { type: 'string' }, parent: ref('Patient') },
      },
      Error: { type: 'object', properties: { patient: ref('Patient'), code: { type: 'integer' } } },
      Unused: { type: 'string' },
    },
  },
  paths: {
    '/patients': {
      get: {
        summary: '查询',
        responses: { '200': json(ref('Patient')), '400': json(ref('Error')) },
      },
    },
    '/health': { get: empty },
  },
});

it('imports Swagger YAML and the three OpenAPI generations with the same call shape', async () => {
  const swagger = parseApiDocument(`swagger: "2.0"
consumes: [application/json]
produces: [application/json]
definitions:
  Patient:
    type: object
    required: [name]
    properties:
      name: {type: string}
paths:
  /patients:
    post:
      parameters:
        - {in: body, name: patient, required: true, schema: {$ref: '#/definitions/Patient'}}
      responses:
        '200': {description: OK, schema: {$ref: '#/definitions/Patient'}}
`);
  const initial = await compile(swagger.document);
  const expected = initial.bindings.operations[0];
  expect(expected.bodies[0].fields).toEqual([{ path: '/name', required: true, type: 'string' }]);
  expect(initial.manifest.operations[0].bodies[0].encoding).toBe('json');
  for (const openapi of ['3.0.3', '3.1.1', '3.2.0', '3.2.1']) {
    const body = json(ref('Patient'));
    const { document } = parseApiDocument(
      JSON.stringify({
        openapi,
        components: { schemas: swagger.document.definitions },
        paths: {
          '/patients': {
            post: { requestBody: { ...body, required: true }, responses: { '200': body } },
          },
        },
      }),
    );
    const { bindings, diagnostics } = await compile(document);
    expect(diagnostics).toEqual([]);
    expect(bindings.operations[0]).toMatchObject({
      bodies: expected.bodies,
      responses: expected.responses,
    });
  }
});

it('traces recursive and transitive models and isolates changes to the affected operation', async () => {
  const before = await compile(patient());
  expect(before.snapshot.services[0].operations[0].modelIds).toEqual(['Error', 'Patient']);
  const digest = before.manifest.operations[0].contractDigest;
  const change = async (modify: (source: ReturnType<typeof patient>) => void) => {
    const source = patient();
    modify(source);
    const next = await compile(source);
    const changes = compareApiSnapshots(before.snapshot, next.snapshot);
    expect(changes.every((c) => c.apiId === 'api0')).toBe(true);
    return { changes, digest: next.snapshot.services[0].operations[0].contractDigest };
  };
  expect(
    await change((s) => {
      s.components.schemas.Unused.type = 'number';
    }),
  ).toEqual({ changes: [], digest });
  expect(
    await change((s) => {
      s.paths['/patients'].get.summary = '查找';
    }),
  ).toEqual({
    changes: [{ apiId: 'api0', impact: 'description', pointer: '/paths/~1patients/get/summary' }],
    digest,
  });
  const model = await change((s) => {
    s.components.schemas.Patient.properties.description.type = 'integer';
  });
  expect(model.digest).not.toBe(digest);
  expect(model.changes[0].pointer).toBe('/components/schemas/Patient/properties/description/type');
  const response = await change((s) => {
    s.paths['/patients'].get.responses['400'] = json({ type: 'string' });
  });
  expect(response.digest).not.toBe(digest);
  expect(response.changes.some((c) => c.pointer.includes('/responses/400/'))).toBe(true);
  const media = await change((s) => {
    const { content } = s.paths['/patients'].get.responses['400'];
    Object.assign(content, { 'text/plain': {} });
  });
  expect(media.digest).not.toBe(digest);
  expect(media.changes).toContainEqual({
    apiId: 'api0',
    impact: 'call',
    pointer: '/paths/~1patients/get/responses/400/content/text~1plain',
  });
  const moved = structuredClone(before.snapshot);
  moved.services[0].endpoints[0].baseUrl = '/new';
  expect(compareApiSnapshots(before.snapshot, moved).map((c) => c.impact)).toEqual([
    'reauthorize',
    'reauthorize',
  ]);
});

it('keeps readable documentation for unsupported operations and does not guess any codecs', async () => {
  const { bindings, manifest, diagnostics } = await compile({
    openapi: '3.2.1',
    paths: {
      '/patients': {
        query: {
          ...empty,
          parameters: [
            {
              name: 'filter',
              in: 'querystring',
              content: { 'application/x-www-form-urlencoded': {} },
            },
          ],
        },
        additionalOperations: { findPatient: empty },
      },
      '/unresolved': {
        get: { responses: { 200: json({ $ref: 'https://example.invalid/model' }) } },
      },
      '/watch': {
        get: {
          responses: {
            200: { content: { 'application/json': { itemSchema: { type: 'integer' } } } },
          },
        },
      },
      '/invalid': {
        get: { responses: { 200: { content: { 'application/json; charset=utf-8': {} } } } },
      },
      '/xml': { post: { ...empty, requestBody: { content: { 'application/xml': {} } } } },
      '/health': { get: empty },
    },
  });
  expect(bindings.operations[0].capabilities).toMatchObject({
    debug: { supported: true },
    execute: { supported: false },
  });
  expect(bindings.operations[1].method).toBe('findPatient');
  expect(diagnostics).toContainEqual(
    expect.objectContaining({
      code: 'UNRESOLVED_REFERENCE',
      pointer: '/paths/~1unresolved/get/responses/200/content/application~1json/schema/$ref',
    }),
  );
  expect(manifest.operations.map((op) => op.path)).toEqual(['/health']);
});

it('checks path overrides, mutually exclusive queries, request encoding and output bindings', async () => {
  const parameter = { in: 'query', name: 'page', schema: { type: 'integer' } };
  const { manifest, bindings } = await compile({
    openapi: '3.2.1',
    paths: {
      '/patients': {
        parameters: [parameter],
        get: { ...empty, parameters: [{ name: 'filter', in: 'querystring' }] },
        post: {
          parameters: [{ ...parameter, required: true }],
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {},
              'application/x-www-form-urlencoded': {},
            },
          },
          responses: {
            '2XX': json({ properties: { total: { type: 'integer' } } }),
            default: { description: '失败' },
          },
        },
      },
    },
  });
  expect(bindings.operations[0].capabilities.execute).toMatchObject({
    supported: false,
    code: 'INVALID_PARAMETER',
  });
  expect(manifest.operations[0].parameters).toHaveLength(1);
  expect(manifest.operations[0].bodies.map((b) => b.encoding)).toEqual(['multipart', 'form']);
  const location = { scope: 'page', flowId: 'submit', nodeId: 'save' } as const;
  const props = { apiId: 'api1', mediaType: 'multipart/form-data', bodyFields: {} };
  expect(checkApiBindings(bindings, [{ location, props }])[0].pointer).toContain(
    '/queryParams/page',
  );
  const usage = {
    location,
    props: { ...props, queryParams: { page: { type: 'number', value: 1 } } },
    outputs: [
      { status: '2XX', mediaType: 'application/json', path: '/total' },
      { status: '2XX', mediaType: 'application/json', path: '/rows' },
    ],
  };
  expect(checkApiBindings(bindings, [usage])).toEqual([
    expect.objectContaining({ code: 'MISSING_OUTPUT', pointer: '/rows' }),
  ]);
});

it('identifies unimported paths without blocking unrelated local operations', async () => {
  const { document, diagnostics } = inspectApiDocument({
    openapi: '3.2.1',
    paths: { '/other': { $ref: 'other.yaml#/paths/~1other' }, '/health': { get: empty } },
  });
  expect(diagnostics[0].pointer).toBe('/paths/~1other/$ref');
  const pending = compile(document);
  document.paths = {};
  const result = await pending;
  expect(result.manifest.operations[0].path).toBe('/health');
  expect(result.snapshot.services[0].document.paths).toHaveProperty('/health');
});

it('rejects unsafe or ambiguous input before resolving operations', () => {
  expect(() => parseApiDocument('openapi: 3.2.1\npaths: &a {}\ncopy: *a')).toThrow();
  expect(() => parseApiDocument('openapi: 3.2.0\nopenapi: 3.0.0')).toThrow();
  expect(() => parseApiDocument('{"openapi":"3.2.1","__proto__":{}}')).toThrow();
  expect(() => parseApiDocument('openapi: 4.0.0')).toThrow();
  expect(() => parseApiDocument(' '.repeat(2 * 1024 * 1024 + 1))).toThrow();
});
