import { browserApiHost, compileApiSnapshot } from '@origamix/api-core';
import type { ProjectApiDocument } from '@origamix/shared';

// Keep the existing login and CRUD page fixture's stable IDs while exercising the new compiler.
export const patientInstallation = async (fixture: ProjectApiDocument) => {
  const services = fixture.services.map((service) => {
    const paths: Record<string, Record<string, unknown>> = {};
    const operations = fixture.operations
      .filter((op) => op.serviceId === service.serviceId)
      .map((op) => {
        const method = op.method.toLowerCase();
        const route = (paths[op.path] ??= {});
        const parameters = op.path.includes('{id}')
          ? [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }]
          : op.apiId === 'list'
            ? [{ in: 'query', name: 'page', schema: { type: 'integer' } }]
            : [];
        const body = method === 'post' || method === 'put';
        route[method] = {
          parameters,
          ...(body
            ? {
                requestBody: {
                  required: true,
                  content: { 'application/json': { schema: { type: 'object' } } },
                },
              }
            : {}),
          responses: {
            '200': {
              description: '成功',
              content: { 'application/json': { schema: op.responseSchema ?? {} } },
            },
          },
        };
        return {
          apiId: op.apiId,
          operationKey: op.apiId,
          revision: 1,
          pointer: '/paths/' + op.path.replaceAll('/', '~1') + '/' + method,
        };
      });
    return {
      name: service.name,
      serviceId: service.serviceId,
      operations,
      models: [],
      auth: 'inherit' as const,
      endpoints: [{ environmentId: 'default', baseUrl: '/test/' + service.serviceId }],
      responsePolicy: { dataPath: '/data' },
      document: { openapi: '3.2.1', info: { title: service.name, version: '1' }, paths },
    };
  });
  const compiled = await compileApiSnapshot(
    {
      version: 1,
      projectId: fixture.projectId,
      snapshotId: 'patients',
      revision: fixture.revision,
      services,
    },
    browserApiHost,
  );
  return compiled.snapshot;
};
