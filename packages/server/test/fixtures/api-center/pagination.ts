import type {
  ApiCenterProject,
  ApiBindingDescription,
  ApiExecutionManifest,
  ApiScenario,
  ApiSnapshot,
  ApiCallResult,
  PageFlowNode,
} from '@origamix/shared';

const mediaType = 'application/json';
const origin = 'https://clinic.example.invalid';
const versionedFields = {
  1: { query: 'page', rows: 'records' },
  2: { query: 'pageNumber', rows: 'items' },
} as const;

// Synthetic OpenAPI inputs for the compiler. The operation and the Patient model keep their identity.
export const patientSpec = (revision: 1 | 2) => {
  const { query, rows } = versionedFields[revision];
  const reply = (description: string, data: object) => ({
    description,
    content: {
      [mediaType]: { schema: { type: 'object', required: ['data'], properties: { data } } },
    },
  });
  return {
    openapi: '3.2.1',
    info: { title: '患者服务', version: revision + '.0.0' },
    servers: [{ url: origin }],
    components: {
      securitySchemes: { session: { type: 'http', scheme: 'bearer' } },
      schemas: {
        Patient: {
          type: 'object',
          required: ['id', 'name'],
          properties: { id: { type: 'string' }, name: { type: 'string' } },
        },
      },
    },
    paths: {
      '/patients': {
        get: {
          operationId: 'listPatients',
          summary: '分页查询',
          security: [{ session: [] }],
          parameters: [
            { name: query, in: 'query', required: true, schema: { type: 'integer', minimum: 1 } },
          ],
          responses: {
            '200': reply('分页结果', {
              type: 'object',
              required: [rows, 'total'],
              properties: {
                [rows]: { type: 'array', items: { $ref: '#/components/schemas/Patient' } },
                total: { type: 'integer' },
              },
            }),
            '400': reply('页码无效', { type: 'null' }),
            '401': reply('未登录', { type: 'null' }),
          },
        },
      },
    },
  };
};

// Expected artifacts, independent of any parser or request compiler.
export const patientContracts = (revision: 1 | 2) => {
  const { query, rows } = versionedFields[revision];
  const document = patientSpec(revision);
  const source = { workspaceId: 'local', apiProjectId: 'clinicApi' };
  const model = { modelId: 'patient', revision: 1, pointer: '/components/schemas/Patient' };
  const operation = {
    operationKey: 'patients',
    revision,
    pointer: '/paths/~1patients/get',
    modelIds: [model.modelId],
    contractDigest:
      revision === 1
        ? 'e2b4683b367f4d16e93aa195d81d9cbd59c75fe42275474c96fc3c1703e2b313'
        : '9fca27050379bd90ce84a8be36e4e743e269908a4a20676b558e0df4507b0764',
  };
  const service = {
    serviceId: 'clinic',
    name: '患者服务',
    document,
    operations: [operation],
    models: [model],
  };
  const project: ApiCenterProject = {
    ...source,
    name: '门诊',
    version: 1,
    revision,
    services: [
      { ...service, folders: [], environments: [], operations: [{ ...operation, folder: '' }] },
    ],
  };
  const baseline = { projectId: 'project_console', snapshotId: 'snapshot_' + revision, revision };
  const target = {
    serviceId: 'installedClinic',
    endpoints: [{ environmentId: 'test', baseUrl: origin }],
    responsePolicy: { dataPath: '/data' },
    auth: 'inherit' as const,
  };
  const ref = {
    apiId: 'list',
    method: 'GET',
    path: '/patients',
    serviceId: target.serviceId,
    contractDigest: operation.contractDigest,
  };
  const snapshot: ApiSnapshot = {
    version: 1,
    ...baseline,
    services: [
      {
        ...structuredClone(service),
        ...structuredClone(target),
        source: {
          ...source,
          revision,
          serviceId: service.serviceId,
          contracts: [
            { operationKey: operation.operationKey, contractDigest: operation.contractDigest },
          ],
        },
        operations: [{ ...operation, apiId: ref.apiId }],
      },
    ],
  };
  const supported = { supported: true } as const;
  const parameter = { in: 'query' as const, name: query, required: true, type: 'integer' as const };
  const bindings: ApiBindingDescription = {
    version: 1,
    ...baseline,
    operations: [
      {
        ...ref,
        name: '分页查询',
        capabilities: { document: supported, execute: supported, debug: supported },
        parameters: [parameter],
        bodies: [],
        responses: [
          {
            status: '200',
            mediaType,
            fields: [
              { path: '/' + rows, type: 'array', required: true },
              { path: '/total', type: 'integer', required: true },
            ],
          },
          { status: '400', mediaType, fields: [] },
          { status: '401', mediaType, fields: [] },
        ],
      },
    ],
  };
  const manifest: ApiExecutionManifest = {
    version: 1,
    ...baseline,
    services: [target],
    operations: [
      {
        ...ref,
        parameters: [{ ...parameter, style: 'form', explode: true }],
        bodies: [],
        responses: ['200', '400', '401'].map((status) => ({ status, mediaType, decoder: 'json' })),
      },
    ],
  };
  const node: PageFlowNode = {
    id: 'list',
    type: 'interfaceRequest',
    prev: ['start'],
    next: ['success'],
    props: {
      apiId: ref.apiId,
      queryParams: {
        [query]: { type: 'contextValue', value: 'state.table_patients.pagination.current' },
      },
    },
  };
  const data = { total: 2, [rows]: [{ id: 'p2', name: '样例乙' }] };
  const scenario: ApiScenario = {
    version: 1,
    ...source,
    serviceId: service.serviceId,
    operationKey: operation.operationKey,
    contractDigest: operation.contractDigest,
    revision: 1,
    scenarioId: 'secondPage',
    name: '第二页',
    outcome: { kind: 'response', status: 200, mediaType, body: JSON.stringify({ data }) },
  };
  const result: ApiCallResult = { ok: true, status: 200, data, error: null };
  return {
    project,
    snapshot,
    bindings,
    manifest,
    node,
    scenario,
    result,
    request: { method: 'GET', url: origin + '/patients?' + query + '=2' },
    tableValue: 'result.list.data.' + rows,
  };
};
