import { browserApiHost, compileApiSnapshot } from '@origamix/api-core';
const operations = [
  ['users', 'login', 'POST', '/login', '登录'],
  ['users', 'me', 'GET', '/me', '当前用户'],
  ['clinic', 'list', 'GET', '/patients', '分页查询'],
  ['clinic', 'detail', 'GET', '/patients/{id}', '详情'],
  ['clinic', 'create', 'POST', '/patients', '新增'],
  ['clinic', 'edit', 'PUT', '/patients/{id}', '编辑'],
  ['clinic', 'remove', 'DELETE', '/patients/{id}', '删除'],
] as const;

export const patientInstallation = async (projectId: string, changedApi?: string) => {
  const services = [
    { serviceId: 'users', name: '用户' },
    { serviceId: 'clinic', name: '患者' },
  ].map((service) => {
    const paths: Record<string, Record<string, unknown>> = {};
    const selected = operations
      .filter(([id]) => id === service.serviceId)
      .map(([, apiId, verb, path, summary]) => {
        const op = { apiId, method: verb, path };
        const data =
          apiId === changedApi
            ? { tenant: { type: 'string' } }
            : apiId === 'list'
              ? { records: { type: 'array' }, total: { type: 'integer' } }
              : {};
        const schema = {
          type: 'object',
          properties: { data: { type: 'object', properties: data } },
        };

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
          summary,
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
              content: { 'application/json': { schema } },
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
      operations: selected,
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
      projectId,
      snapshotId: changedApi ? 'changed' : 'patients',
      revision: changedApi ? 2 : 1,
      services,
    },
    browserApiHost,
  );
  return compiled.snapshot;
};
