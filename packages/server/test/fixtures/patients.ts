import type { ProjectApiDocument, ApiRequestReference } from '@origamix/shared';
// In-process Fetch boundary. A new pair of services owns its data for each test.
export const patientServices = (contractVersion?: 1 | 2) => {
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
      const value = searchParams.get(contractVersion === 2 ? 'pageNumber' : 'page');
      if (contractVersion && (!value || !/^[1-9]\d*$/.test(value))) return reply(null, 400);
      const start = Math.max(0, Number(value ?? 1) - 1);
      return reply({
        total: patients.size,
        [contractVersion === 2 ? 'items' : 'records']: Array.from(patients, ([id, name]) => ({
          id,
          name,
        })).slice(start, start + 1),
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
      auth: 'inherit' as const,
      responsePolicy: { dataPath: 'data' },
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
        requestSchema: {
          type: 'object',
          properties: { query: { type: 'object', properties: { page: { type: 'integer' } } } },
        },
        responseSchema: {
          type: 'object',
          properties: {
            data: {
              type: 'object',
              properties: { records: { type: 'array' }, total: { type: 'integer' } },
            },
          },
        },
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

export const bindPatientActions = (schema: import('@origamix/shared').OrigamixPageSchema) => {
  const root = schema.layout.structure[schema.layout.root]!;
  const context = (value: string) => ({ type: 'contextValue' as const, value });
  const current = 'state.table_patients.pagination.current';
  schema.elements.table_patients = {
    type: 'table',
    props: {
      rowKey: 'id',
      columns: [
        { title: 'ID', dataIndex: 'id' },
        { title: '姓名', dataIndex: 'name' },
      ],
      paginationMode: 'remote',
      pagination: { current: 1, pageSize: 1, total: 0 },
    },
  };
  schema.elements.form_patient = { type: 'form', props: {} };
  schema.layout.structure.form_patient = ['input_id', 'input_name'];
  schema.elements.input_id = {
    type: 'input',
    props: { fieldName: 'id', placeholder: '编辑或删除的患者 ID' },
  };
  schema.elements.input_name = { type: 'input', props: { fieldName: 'name', placeholder: '姓名' } };
  root.push('form_patient');
  for (const [action, text] of [
    ['query', '查询'],
    ['create', '新增'],
    ['edit', '编辑'],
    ['remove', '删除'],
  ] as const) {
    const id = 'button_' + action;
    schema.elements[id] = { type: 'button', props: { text } };
    root.push(id);
    schema.bindElements.push({ id, event: 'onClick', flowId: action });
    const nodes: import('@origamix/shared').PageFlow['nodes'] = {
      start: {
        id: 'start',
        type: 'start',
        props: {},
        prev: [],
        next: [action === 'query' ? 'list' : 'write'],
      },
      list: {
        id: 'list',
        type: 'interfaceRequest',
        props: { apiId: 'list', queryParams: { page: context(current) } },
        prev: [action === 'query' ? 'start' : 'write'],
        next: ['success'],
      },
      success: {
        id: 'success',
        type: 'condition',
        prev: ['list'],
        next: ['show'],
        props: {
          judgment: context('result.list.ok'),
          condition: [{ value: true, nextNode: 'show' }],
        },
      },
      show: {
        id: 'show',
        type: 'setElementProps',
        prev: ['success'],
        next: [],
        props: {
          setters: [
            {
              elementId: 'table_patients',
              propName: 'dataSource',
              value: context('result.list.data.records'),
            },
            {
              elementId: 'table_patients',
              propName: 'pagination',
              value: {
                type: 'function',
                value: {
                  params: [
                    { name: 'current', value: current },
                    { name: 'total', value: 'result.list.data.total' },
                  ],
                  body: 'return {current,total,pageSize:1};',
                },
              },
            },
          ],
        },
      },
    };
    if (action !== 'query')
      nodes.write = {
        id: 'write',
        type: 'interfaceRequest',
        prev: ['start'],
        next: ['list'],
        props: {
          apiId: action,
          ...(action === 'create' ? {} : { pathParams: { id: context('state.input_id.value') } }),
          ...(action === 'remove'
            ? {}
            : { bodyFields: { name: context('state.input_name.value') } }),
        },
      };
    schema.flows[action] = { startId: 'start', nodes };
  }
  root.push('table_patients');
  schema.bindElements.push({ id: 'table_patients', event: 'onChange', flowId: 'query' });
};
