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
    mediaType: Type.Optional(Type.String({ maxLength: 200, pattern: '^[^/;\\s]+/[^/;\\s]+$' })),
    queryString: Type.Optional(HyperValueSchema),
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

const schemaTypes = new Set(['number', 'integer', 'boolean', 'string', 'null', 'object', 'array']);
const validType = (value: unknown) => typeof value === 'string' && schemaTypes.has(value);
const validKeyword = (key: string, value: unknown, depth: number): boolean => {
  const child = (entry: unknown) => isApiSchema(entry, depth + 1);
  switch (key) {
    case 'type':
      return (
        value === undefined ||
        (Array.isArray(value) ? value.length > 0 && value.every(validType) : validType(value))
      );
    case 'enum':
      return Array.isArray(value) && value.length > 0;
    case 'description':
    case 'title':
    case 'format':
    case 'pattern':
      return typeof value === 'string';
    case 'nullable':
    case 'readOnly':
    case 'writeOnly':
    case 'uniqueItems':
      return typeof value === 'boolean';
    case 'minLength':
    case 'maxLength':
    case 'minItems':
    case 'maxItems':
      return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
    case 'minimum':
    case 'maximum':
    case 'multipleOf':
      return typeof value === 'number';
    case 'required':
      return Array.isArray(value) && value.every((name) => typeof name === 'string');
    case 'properties':
      return (
        !!value &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        Object.values(value).every(child)
      );
    case 'items':
      return child(value);
    case 'additionalProperties':
      return typeof value === 'boolean' || child(value);
    case 'allOf':
    case 'anyOf':
    case 'oneOf':
      return Array.isArray(value) && value.every(child);
    // Other annotations have already passed the recursive data safety check.
    default:
      return true;
  }
};

// Contracts are data, never executable validators or remote references.
export const isApiSchema = (value: unknown, depth = 0): value is Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value) || depth > 24) return false;
  if (!depth && !safeContractData(value)) return false;

  return Object.entries(value).every(([key, entry]) => validKeyword(key, entry, depth));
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
export const validApiBase = (base: string) => {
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
      endpoints.some((e) => !envIds.has(e.environmentId) || !validApiBase(e.baseUrl))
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
