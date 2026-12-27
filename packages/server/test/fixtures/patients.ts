import type { ProjectApiDocument, ApiRequestReference } from '@origamix/shared';
// In-process Fetch boundary. A new pair of services owns its data for each test.
export const patientServices = () => {
  const patients = new Map([
    ['p1', '样例甲'],
    ['p2', '样例乙'],
  ]);
  let nextId = 3;
  const reply = (data: unknown, status = 200) => Response.json({ data }, { status });
  const users = async (request: Request) => {
    const { pathname } = new URL(request.url);
    if (pathname === '/login' && request.method === 'POST') {
      const { user } = await request.json();
      return ['alice', 'bob'].includes(user)
        ? reply({ token: 'fixture-' + user })
        : reply(null, 401);
    }
    if (pathname === '/me' && request.method === 'GET' && authorized(request))
      return reply({ user: request.headers.get('authorization')!.slice('Bearer fixture-'.length) });
    return reply(null, 401);
  };
  const authorized = (request: Request) =>
    /^Bearer fixture-(alice|bob)$/.test(request.headers.get('authorization') ?? '');
  const clinic = async (request: Request) => {
    if (!authorized(request)) return reply(null, 401);
    const { pathname, searchParams } = new URL(request.url);
    const { method } = request;
    if (pathname === '/patients' && method === 'GET') {
      const start = Math.max(0, Number(searchParams.get('page') ?? 1) - 1);
      return reply({
        total: patients.size,
        records: Array.from(patients, ([id, name]) => ({ id, name })).slice(start, start + 1),
      });
    }
    const id = /^\/patients\/([a-z0-9]+)$/.exec(pathname)?.[1];
    if (id && !patients.has(id)) return reply(null, 404);
    if (id && method === 'GET') return reply({ id, name: patients.get(id) });
    if (id && method === 'DELETE') return reply(patients.delete(id));
    if ((pathname === '/patients' && method === 'POST') || (id && method === 'PUT')) {
      const { name } = await request.json();
      if (typeof name !== 'string' || !name.trim()) return reply(null, 400);
      const key = id ?? 'p' + nextId++;
      patients.set(key, name);
      return reply({ id: key, name });
    }
    return reply(null, 404);
  };
  return { users, clinic };
};

export const patientApi = (projectId: string): ProjectApiDocument => {
  const environments = [
    { environmentId: 'dev', name: '开发' },
    { environmentId: 'test', name: '测试' },
  ];
  return {
    version: 1,
    projectId,
    revision: 0,
    environments,
    services: [
      { serviceId: 'users', name: '用户' },
      { serviceId: 'clinic', name: '患者' },
    ].map((service) => ({
      ...service,
      endpoints: environments.map(({ environmentId }) => ({
        environmentId,
        baseUrl: '/' + environmentId + '/' + service.serviceId,
      })),
    })),
    operations: [
      {
        apiId: 'login',
        serviceId: 'users',
        method: 'POST',
        path: '/login',
        name: '登录',
        tags: ['认证'],
      },
      {
        apiId: 'me',
        serviceId: 'users',
        method: 'GET',
        path: '/me',
        name: '当前用户',
        tags: ['认证'],
      },
      {
        apiId: 'list',
        serviceId: 'clinic',
        method: 'GET',
        path: '/patients',
        name: '分页查询',
        tags: ['患者'],
      },
      {
        apiId: 'detail',
        serviceId: 'clinic',
        method: 'GET',
        path: '/patients/{id}',
        name: '详情',
        tags: ['患者'],
      },
      {
        apiId: 'create',
        serviceId: 'clinic',
        method: 'POST',
        path: '/patients',
        name: '新增',
        tags: ['患者'],
      },
      {
        apiId: 'edit',
        serviceId: 'clinic',
        method: 'PUT',
        path: '/patients/{id}',
        name: '编辑',
        tags: ['患者'],
      },
      {
        apiId: 'remove',
        serviceId: 'clinic',
        method: 'DELETE',
        path: '/patients/{id}',
        name: '删除',
        tags: ['患者'],
      },
    ],
  };
};
export const patientDetail: ApiRequestReference = {
  apiId: 'detail',
  pathParams: { id: { type: 'string', value: 'p1' } },
};
