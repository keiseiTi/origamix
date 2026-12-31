import { Type, type Static } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
import {
  ApiCenterProjectSchema,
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

export const ApiChangeSchema = Type.Union([
  Type.Object(
    {
      kind: Type.Literal('import'),
      ...source,
      text: Type.String({ minLength: 1, maxLength: 1048576 }),
    },
    strict,
  ),
  Type.Object({ kind: Type.Literal('archive'), ...source }, strict),
  Type.Object(
    {
      kind: Type.Literal('install'),
      ...source,
      ...target,
      operationKeys: Type.Array(id, { minItems: 1, maxItems: 200, uniqueItems: true }),
      baseUrl: Type.String({ minLength: 1, maxLength: 2048 }),
      previewUrl: Type.Optional(Type.String({ minLength: 1, maxLength: 2048 })),
      auth: Type.Optional(ApiSnapshotSchema.properties.services.items.properties.auth),
      responsePolicy: Type.Optional(
        ApiSnapshotSchema.properties.services.items.properties.responsePolicy,
      ),
    },
    strict,
  ),
  Type.Object({ kind: Type.Literal('detach'), ...target, serviceId: id }, strict),
]);
export type ApiChangeRequest = Static<typeof ApiChangeSchema>;
const scope = Type.Union([
  Type.Object({ creation: Type.Literal(true) }, strict),
  Type.Object({ apiProjectId }, strict),
  Type.Object({ projectId }, strict),
]);
export const ApiCenterCommands = {
  create: Type.Object({ name, requestId }, strict),
  read: Type.Object({ apiProjectId }, strict),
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
const summary = { apiProjectId, revision, name, archived: Type.Boolean() };
const receipt = Type.Object({ requestId, revision, id }, strict);
const operation = ApiBindingDescriptionSchema.properties.operations.items;
const responses = {
  list: Type.Array(Type.Object(summary, strict)),
  read: Type.Object({ project: ApiCenterProjectSchema, archived: Type.Boolean() }, strict),
  installed: Type.Union([Type.Null(), ApiSnapshotSchema]),
  preview: Type.Object(
    {
      confirmation: Type.String({ pattern: '^[a-f0-9]{64}$' }),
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
