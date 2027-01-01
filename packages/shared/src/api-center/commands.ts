import { Type, type Static } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
import {
  serviceLayout,
  ApiCenterProjectSchema,
  ApiScenarioSchema,
  ApiSnapshotSchema,
  ApiBindingDescriptionSchema,
} from './contracts.ts';

const strict = { additionalProperties: false } as const;
const { apiProjectId, revision, name } = ApiCenterProjectSchema.properties;
const { projectId } = ApiSnapshotSchema.properties;
const requestId = Type.String({ pattern: '^[A-Za-z0-9_-]{12,80}$' });
const id = apiProjectId;
const source = { apiProjectId, revision };
const target = {
  projectId,
  installedRevision: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
};

const text = Type.String({ minLength: 1, maxLength: 1048576 });
const folder = Type.String({ maxLength: 200 });
const pointer = Type.String({ minLength: 1, maxLength: 2048 });
const selection = Type.Array(id, { maxItems: 200, uniqueItems: true });
const match = Type.Object({ pointer, target: Type.Optional(id) }, strict);
const destination = {
  baseUrl: Type.String({ minLength: 1, maxLength: 2048 }),
  previewUrl: Type.Optional(Type.String({ minLength: 1, maxLength: 2048 })),
  auth: ApiSnapshotSchema.properties.services.items.properties.auth,
};
export const ApiChangeSchema = Type.Union([
  Type.Object(
    {
      kind: Type.Literal('import'),
      ...source,
      serviceId: id,
      sourceName: name,
      text,
      folder: Type.Optional(folder),
      selections: Type.Optional(Type.Array(match, { maxItems: 200 })),
    },
    strict,
  ),
  Type.Object(
    {
      kind: Type.Literal('edit'),
      ...source,
      serviceId: id,
      name,
      text,
      ...serviceLayout,
      newFolder: Type.Optional(folder),
      moves: Type.Array(Type.Object({ operationKey: id, folder, pointer }, strict), {
        maxItems: 200,
      }),
      remove: selection,
    },
    strict,
  ),
  Type.Object({ kind: Type.Literal('addService'), ...source, name }, strict),
  Type.Object({ kind: Type.Literal('rename'), ...source, name }, strict),
  Type.Object({ kind: Type.Literal('copy'), ...source, text }, strict),
  Type.Object({ kind: Type.Literal('archive'), ...source }, strict),
  Type.Object(
    {
      kind: Type.Literal('install'),
      ...source,
      ...target,
      operationKeys: Type.Array(id, { minItems: 1, maxItems: 200, uniqueItems: true }),
      ...destination,
      auth: Type.Optional(destination.auth),
      responsePolicy: Type.Optional(
        ApiSnapshotSchema.properties.services.items.properties.responsePolicy,
      ),
    },
    strict,
  ),
  Type.Object(
    {
      kind: Type.Literal('upgrade'),
      ...target,
      ...source,
      ...destination,
      serviceId: id,
      mode: Type.Union([Type.Literal('replace'), Type.Literal('parallel')]),
    },
    strict,
  ),
  Type.Object({ kind: Type.Literal('remove'), ...target, serviceId: id }, strict),
  Type.Object({ kind: Type.Literal('detach'), ...target, serviceId: id }, strict),
]);
export type ApiChangeRequest = Static<typeof ApiChangeSchema>;
const scope = Type.Union([
  Type.Object({ creation: Type.Literal(true) }, strict),
  Type.Object({ apiProjectId }, strict),
  Type.Object({ projectId }, strict),
]);
const { contractDigest, operationKey, serviceId, scenarioId, outcome } =
  ApiScenarioSchema.properties;
const operationScope = { apiProjectId, serviceId, operationKey };
const scenarioScope = {
  ...operationScope,
  application: Type.Optional(Type.Object({ projectId, snapshotId: id, apiId: id }, strict)),
};

const exportRequest = Type.Object(
  {
    ...source,
    serviceId: Type.Optional(serviceId),
    operationKeys: Type.Optional(selection),
    target: Type.Union(
      (['native', '2.0', '3.0', '3.1', '3.2'] as const).map((v) => Type.Literal(v)),
    ),
    format: Type.Union([Type.Literal('json'), Type.Literal('yaml')]),
    examples: Type.Boolean(),
    addresses: Type.Boolean(),
    scenarios: Type.Boolean(),
    merge: Type.Boolean(),
  },
  strict,
);
export type ApiExportRequest = Static<typeof exportRequest>;
export const ApiCenterCommands = {
  export: exportRequest,
  scenarios: Type.Object(scenarioScope, strict),
  scenario: Type.Object({ ...scenarioScope, scenarioId, revision }, strict),
  editScenario: Type.Object(
    {
      ...operationScope,
      contractDigest,
      requestId,
      target: Type.Optional(Type.Object({ scenarioId, revision }, strict)),
      value: Type.Union([Type.Null(), Type.Object({ name, outcome }, strict)]),
    },
    strict,
  ),
  create: Type.Object({ name, requestId }, strict),
  read: Type.Object({ apiProjectId }, strict),
  references: Type.Object({ projectId, snapshotId: id }, strict),
  installed: Type.Object({ projectId }, strict),
  preview: Type.Object({ change: ApiChangeSchema }, strict),
  confirm: Type.Object(
    {
      change: ApiChangeSchema,
      confirmation: Type.String({ pattern: '^[a-f0-9]{64}$' }),
      requestId,
    },
    strict,
  ),
  receipt: Type.Object({ scope, requestId }, strict),
};
const access = Type.Object(
  {
    use: Type.Boolean(),
    edit: Type.Boolean(),
    install: Type.Boolean(),
    manage: Type.Boolean(),
    export: Type.Boolean(),
  },
  strict,
);
const summary = { apiProjectId, revision, name, archived: Type.Boolean(), access };
const receipt = Type.Object({ requestId, revision, id }, strict);
const operation = ApiBindingDescriptionSchema.properties.operations.items;
export type ScenarioScope = Static<typeof ApiCenterCommands.scenarios>;
export type ScenarioEdit = Static<typeof ApiCenterCommands.editScenario>;
const responses = {
  export: Type.Object(
    {
      files: Type.Array(Type.Object({ name, text: Type.String() }, strict)),
      warnings: Type.Array(Type.String()),
    },
    strict,
  ),
  scenarios: Type.Array(
    Type.Object({ scenarioId, revision, name, contractDigest, valid: Type.Boolean() }, strict),
  ),
  scenario: ApiScenarioSchema,
  list: Type.Array(Type.Object(summary, strict)),
  read: Type.Object({ project: ApiCenterProjectSchema, archived: Type.Boolean() }, strict),
  references: Type.Array(
    Type.Object(
      {
        scope: Type.Union(
          (['working', 'revision', 'applied', 'auth', 'initialization'] as const).map((s) =>
            Type.Literal(s),
          ),
        ),
        apiId: Type.Optional(id),
        pageId: Type.Optional(Type.String()),
        revisionId: Type.Optional(Type.String()),
        flowId: Type.Optional(Type.String()),
        nodeId: Type.String(),
        location: Type.String(),
        outputs: Type.Array(Type.Object({ nodeId: Type.String(), path: Type.String() }, strict)),
      },
      strict,
    ),
  ),
  installed: Type.Union([Type.Null(), ApiSnapshotSchema]),
  preview: Type.Object(
    {
      confirmation: Type.String({ pattern: '^[a-f0-9]{64}$' }),
      blocked: Type.Optional(Type.String()),
      operations: Type.Array(operation),
      warnings: Type.Array(Type.String()),
      revision,
    },
    strict,
  ),
  receipt: Type.Union([Type.Null(), receipt]),
  saved: receipt,
};
export type ApiCenterResponse = { [K in keyof typeof responses]: Static<(typeof responses)[K]> };
export const checkApiCenterResponse = <K extends keyof ApiCenterResponse>(
  kind: K,
  value: unknown,
): ApiCenterResponse[K] => {
  if (!Check(responses[kind], value)) throw new Error('API 中心返回的数据格式无效');
  return value as ApiCenterResponse[K];
};
