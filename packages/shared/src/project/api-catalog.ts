import { Type, type Static } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
import { HyperValueSchema } from '../flow/hyper-value.ts';

const strict = { additionalProperties: false } as const;
const id = Type.String({ pattern: '^[A-Za-z][A-Za-z0-9_-]{0,63}$' });
const name = Type.String({ minLength: 1, maxLength: 100, pattern: '^\\S(?:.*\\S)?$' });
const bindings = Type.Record(
  Type.String({ pattern: '^[A-Za-z0-9_.-]{1,100}$' }),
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
    bodyParams: Type.Optional(HyperValueSchema),
  },
  strict,
);
export type ApiRequestReference = Static<typeof ApiRequestReferenceSchema>;
export const isApiRequestReference = (value: unknown): value is ApiRequestReference =>
  Check(ApiRequestReferenceSchema, value);

const service = Type.Object(
  {
    serviceId: id,
    name,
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
const operation = Type.Object(
  {
    apiId: id,
    serviceId: id,
    name,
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
  for (const { endpoints } of services) {
    if (
      !unique(endpoints.map((e) => e.environmentId)) ||
      endpoints.some((e) => !envIds.has(e.environmentId) || !validBase(e.baseUrl))
    )
      return false;
  }
  return operations.every(
    (o) =>
      serviceIds.has(o.serviceId) &&
      !/[{}]/.test(o.path.replace(/\{[A-Za-z_][A-Za-z0-9_.-]*\}/g, '')) &&
      !o.path.split('/').some((part) => /^(?:\.|%2e){1,2}$/i.test(part)),
  );
};
