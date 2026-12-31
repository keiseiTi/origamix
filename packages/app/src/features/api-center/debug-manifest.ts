import type { ProjectApiDocument, ProjectApiOperation } from '@origamix/shared';
import { browserApiHost, compileApiSnapshot } from '@origamix/api-core';

// The manual HTTP scratchpad owns no installed operation. Compile only the selected request.
export const debugManifest = async (doc: ProjectApiDocument, op: ProjectApiOperation) => {
  const service = doc.services.find((s) => s.serviceId === op.serviceId);
  if (!service) throw new Error('找不到调试服务');
  const { responsePolicy: policy } = service;
  const pointer = (path: string) =>
    '/' +
    path
      .split('.')
      .map((part) => part.replaceAll('~', '~0').replaceAll('/', '~1'))
      .join('/');
  const properties = op.requestSchema?.properties as
    Record<string, { properties?: Record<string, unknown>; required?: string[] }> | undefined;
  const parameters = ['path', 'query', 'header'].flatMap((group) => {
    const schema = properties?.[group];
    const names = new Set(Object.keys(schema?.properties ?? {}));
    if (group === 'path')
      for (const match of op.path.matchAll(/\{([^}]+)\}/g)) names.add(match[1]!);
    return [...names].map((name) => ({
      name,
      in: group,
      required: group === 'path' || !!schema?.required?.includes(name),
      schema: schema?.properties?.[name] ?? {},
    }));
  });
  const method = op.method.toLowerCase();
  const operation = {
    parameters,
    ...(method === 'get'
      ? {}
      : { requestBody: { content: { 'application/json': { schema: properties?.body ?? {} } } } }),
    responses: {
      default: { description: '调试', content: { 'application/json': {}, 'text/plain': {} } },
    },
  };
  const { manifest } = await compileApiSnapshot(
    {
      version: 1,
      projectId: doc.projectId,
      revision: doc.revision,
      snapshotId: 'debug',
      services: [
        {
          serviceId: service.serviceId,
          name: service.name,
          endpoints: service.endpoints,
          auth: service.auth ?? 'none',
          responsePolicy: {
            ...(policy?.dataPath ? { dataPath: pointer(policy.dataPath) } : {}),
            ...(policy?.messagePath ? { messagePath: pointer(policy.messagePath) } : {}),
            ...(policy?.successPath && policy.successValues
              ? { success: { path: pointer(policy.successPath), values: policy.successValues } }
              : {}),
          },
          document: {
            openapi: '3.2.1',
            info: { title: service.name, version: '1' },
            paths: { [op.path]: { [method]: operation } },
          },
          operations: [
            {
              apiId: op.apiId,
              operationKey: op.apiId,
              pointer:
                '/paths/' + op.path.replaceAll('~', '~0').replaceAll('/', '~1') + '/' + method,
              revision: 1,
            },
          ],
          models: [],
        },
      ],
    },
    browserApiHost,
  );
  return manifest;
};
