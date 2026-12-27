import { Type, type Static } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
import { HyperValueSchema } from '../flow/hyper-value.ts';

const strict = { additionalProperties: false } as const;
const id = Type.String({ pattern: '^[A-Za-z][A-Za-z0-9_-]{0,63}$' });
const name = Type.String({ minLength: 1, maxLength: 100, pattern: '^\\S(?:.*\\S)?$' });
const bindings = Type.Record(
  Type.String({ pattern: '^(?!(?:constructor|prototype|__proto__)$)[A-Za-z0-9_.-]{1,100}$' }),
  HyperValueSchema,
  { additionalProperties: false },
);

// The node binds values. The service, URL, method and contract belong to the project.
export const ApiRequestReferenceSchema = Type.Object(
  {
    apiId: id,
    pathParams: Type.Optional(bindings),
    queryParams: Type.Optional(bindings),
    headers: Type.Optional(bindings),
    bodyFields: Type.Optional(bindings),
    bodyParams: Type.Optional(HyperValueSchema),
  },
  strict,
);
export type ApiRequestReference = Static<typeof ApiRequestReferenceSchema>;
export const isApiRequestReference = (value: unknown): value is ApiRequestReference =>
  Check(ApiRequestReferenceSchema, value) && !(value.bodyParams && value.bodyFields);

const service = Type.Object(
  {
    serviceId: id,
    name,
    auth: Type.Optional(Type.Union([Type.Literal('inherit'), Type.Literal('none')])),
    responsePolicy: Type.Optional(
      Type.Object(
        {
          successPath: Type.Optional(name),
          successValues: Type.Optional(
            Type.Array(Type.Union([Type.String(), Type.Number(), Type.Boolean()]), {
              minItems: 1,
              maxItems: 32,
            }),
          ),
          dataPath: Type.Optional(name),
          messagePath: Type.Optional(name),
        },
        strict,
      ),
    ),
    endpoints: Type.Array(
      Type.Object(
        { environmentId: id, baseUrl: Type.String({ minLength: 1, maxLength: 2048 }) },
        strict,
      ),
      { maxItems: 32 },
    ),
  },
  strict,
);
const contract = Type.Record(Type.String(), Type.Unknown());
const operation = Type.Object(
  {
    apiId: id,
    serviceId: id,
    name,
    source: Type.Optional(name),
    requestSchema: Type.Optional(contract),
    responseSchema: Type.Optional(contract),
    operationId: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
    tags: Type.Array(name, { maxItems: 32, uniqueItems: true }),
    method: Type.Union(
      (['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const).map((m) => Type.Literal(m)),
    ),
    path: Type.String({ maxLength: 1024, pattern: '^/(?!/)[^?#\\\\\\s]*$' }),
  },
  strict,
);
export const ProjectApiDocumentSchema = Type.Object(
  {
    version: Type.Literal(1),
    projectId: Type.String({ pattern: '^project_[A-Za-z0-9_-]+$', maxLength: 64 }),
    revision: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    environments: Type.Array(Type.Object({ environmentId: id, name }, strict), { maxItems: 32 }),
    services: Type.Array(service, { maxItems: 100 }),
    operations: Type.Array(operation, { maxItems: 5000 }),
  },
  strict,
);
export type ProjectApiDocument = Static<typeof ProjectApiDocumentSchema>;
export type ProjectApiOperation = ProjectApiDocument['operations'][number];
export type ApiImportPreview = {
  operations: Omit<ProjectApiOperation, 'serviceId' | 'apiId' | 'source'>[];
  warnings: string[];
  failures: string[];
};
export type ApiReview = {
  confirmation: string;
  impacts: { apiId: string; location: string; blocked: boolean }[];
};

const safeContractData = (value: unknown, depth = 0): boolean => {
  if (depth > 64) return false;
  if (!value || typeof value !== 'object')
    return typeof value !== 'number' || Number.isFinite(value);
  return Object.entries(value).every(
    ([key, entry]) =>
      !['$ref', '$dynamicRef', '__proto__', 'constructor', 'prototype'].includes(key) &&
      safeContractData(entry, depth + 1),
  );
};

// Contracts are data, never executable validators or remote references.
export const isApiSchema = (value: unknown, depth = 0): value is Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value) || depth > 24) return false;
  if (!depth && !safeContractData(value)) return false;
  const schema = value as Record<string, unknown>;
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  if (
    schema.type !== undefined &&
    (!types.length ||
      !types.every((t) =>
        ['number', 'integer', 'boolean', 'string', 'null', 'object', 'array'].includes(t),
      ))
  )
    return false;
  for (const [key, entry] of Object.entries(schema)) {
    if (key === 'enum' && (!Array.isArray(entry) || !entry.length)) return false;
    if (['description', 'title', 'format', 'pattern'].includes(key) && typeof entry !== 'string')
      return false;
    if (
      ['nullable', 'readOnly', 'writeOnly', 'uniqueItems'].includes(key) &&
      typeof entry !== 'boolean'
    )
      return false;
    if (
      ['minLength', 'maxLength', 'minItems', 'maxItems'].includes(key) &&
      (typeof entry !== 'number' || !Number.isSafeInteger(entry) || entry < 0)
    )
      return false;
    if (['minimum', 'maximum', 'multipleOf'].includes(key) && typeof entry !== 'number')
      return false;
    if (key === 'required' && (!Array.isArray(entry) || !entry.every((v) => typeof v === 'string')))
      return false;
    if (
      key === 'properties' &&
      (!entry ||
        typeof entry !== 'object' ||
        Array.isArray(entry) ||
        !Object.values(entry).every((child) => isApiSchema(child, depth + 1)))
    )
      return false;
    if (key === 'items' || (key === 'additionalProperties' && typeof entry !== 'boolean')) {
      if (!isApiSchema(entry, depth + 1)) return false;
    }
    if (
      ['allOf', 'anyOf', 'oneOf'].includes(key) &&
      (!Array.isArray(entry) || !entry.every((child) => isApiSchema(child, depth + 1)))
    )
      return false;
  }
  return true;
};
export const emptyProjectApi = (projectId: string): ProjectApiDocument => ({
  version: 1,
  projectId,
  revision: 0,
  environments: [],
  services: [],
  operations: [],
});

const unique = (values: string[]) => new Set(values).size === values.length;
const validBase = (base: string) => {
  if (
    !/^(?:https?:\/\/[^/]|\/(?!\/))/.test(base) ||
    /[\\?#\s]/.test(base) ||
    [...base].some((c) => c.charCodeAt(0) < 32)
  )
    return false;
  try {
    const url = new URL(base, 'https://example.invalid');
    return !url.username && !url.password;
  } catch {
    return false;
  }
};
export const isProjectApiDocument = (input: unknown): input is ProjectApiDocument => {
  if (!Check(ProjectApiDocumentSchema, input)) return false;
  const { services, environments, operations } = input;
  const envIds = new Set(environments.map((e) => e.environmentId));
  const serviceIds = new Set(services.map((s) => s.serviceId));
  if (
    envIds.size !== environments.length ||
    serviceIds.size !== services.length ||
    !unique(environments.map((e) => e.name)) ||
    !unique(services.map((s) => s.name)) ||
    !unique(operations.map((o) => o.apiId)) ||
    !unique(operations.map((o) => o.serviceId + ':' + o.name)) ||
    !unique(
      operations.map(
        (o) => o.serviceId + ':' + o.method + ':' + o.path.replace(/\{[^{}]+\}/g, '{}'),
      ),
    )
  )
    return false;
  for (const { endpoints, responsePolicy: policy } of services) {
    if (
      policy &&
      (!!policy.successPath !== !!policy.successValues ||
        [policy.successPath, policy.dataPath, policy.messagePath].some((path) =>
          path
            ?.split('.')
            .some((part) => !part || ['constructor', 'prototype', '__proto__'].includes(part)),
        ))
    )
      return false;
    if (
      !unique(endpoints.map((e) => e.environmentId)) ||
      endpoints.some((e) => !envIds.has(e.environmentId) || !validBase(e.baseUrl))
    )
      return false;
  }
  return operations.every(
    (o) =>
      (o.requestSchema === undefined || isApiSchema(o.requestSchema)) &&
      (o.responseSchema === undefined || isApiSchema(o.responseSchema)) &&
      serviceIds.has(o.serviceId) &&
      !/[{}]/.test(o.path.replace(/\{[A-Za-z_][A-Za-z0-9_.-]*\}/g, '')) &&
      !o.path.split('/').some((part) => /^(?:\.|%2e){1,2}$/i.test(part)),
  );
};
