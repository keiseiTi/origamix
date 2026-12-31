import { expect, it } from 'vitest';
import { parseApiDocument, planImport } from '@origamix/api-core';
import { newService } from '@/api-center/edit-service';

it('imports Swagger 2 path variables, body and local response definitions from YAML', () => {
  const result = parseApiDocument(`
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
  expect(result.operations.get('/paths/~1patients~1{id}/put')).toMatchObject({
    path: '/patients/{id}',
    definition: {
      operationId: 'edit',
      tags: ['患者'],
      parameters: [{ in: 'body', schema: { $ref: '#/definitions/Patient' } }],
    },
    pathItem: { parameters: [{ name: 'id', in: 'path' }] },
  });
});

it.each(['3.0.3', '3.1.0'])(
  'imports %s JSON and isolates malformed, recursive and external entries',
  async (openapi) => {
    const response = (ref: string) => ({
      get: { responses: { 200: { content: { 'application/json': { schema: { $ref: ref } } } } } },
    });
    const data = await planImport(
      newService('main', '服务'),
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
      'patients',
    );
    expect(data.rows.filter((r) => r.diagnostic).map((r) => r.op.path)).toEqual([
      '/remote',
      '/missing',
    ]);
    expect(data.rows.filter((r) => !r.diagnostic).map((r) => r.op.path)).toEqual([
      '/patients/{id}',
      '/loop',
      '/upload',
    ]);
    expect(data.incoming.diagnostics.length).toBeGreaterThan(0);
  },
);
