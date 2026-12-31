import { Type, type Static } from '@sinclair/typebox';
import { ApiRequestReferenceSchema } from '../project/api-catalog.ts';

const strict = { additionalProperties: false } as const;
const id = ApiRequestReferenceSchema.properties.apiId;
const revision = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });
const name = Type.String({ minLength: 1, maxLength: 200, pattern: '\\S' });
const pointer = Type.String({ maxLength: 2048, pattern: '^(?:/(?:[^~/]|~[01])*)*$' });
export const mediaType = Type.String({ maxLength: 200, pattern: '^[^/;\\s]+/[^/;\\s]+$' });
const digest = Type.String({ pattern: '^[a-f0-9]{64}$' });
const identity = {
  workspaceId: Type.String({ pattern: '^[a-zA-Z0-9_@.:-]{1,128}$' }),
  apiProjectId: id,
};
const asset = { revision, pointer };
const model = Type.Object({ ...asset, modelId: id }, strict);
const operation = Type.Object(
  {
    ...asset,
    operationKey: id,
    contractDigest: digest,
    modelIds: Type.Array(id, { uniqueItems: true }),
  },
  strict,
);

// A service's index points into its document. OpenAPI dialects and $ref resolution belong to api-core.
const service = {
  serviceId: id,
  name,
  document: Type.Record(Type.String(), Type.Unknown()),
  operations: Type.Array(operation),
  models: Type.Array(model),
};

export const serviceLayout = {
  folders: Type.Array(name, { uniqueItems: true, maxItems: 200 }),
  environments: Type.Array(
    Type.Object({ name, baseUrl: Type.String({ minLength: 1, maxLength: 2048 }) }, strict),
    { maxItems: 50 },
  ),
};
const sourceOperation = Type.Object(
  {
    ...operation.properties,
    folder: Type.String({ maxLength: 200 }),
    origin: Type.Optional(
      Type.Object({ name, pointer, digest, operationId: Type.Optional(name) }, strict),
    ),
  },
  strict,
);

export const ApiCenterProjectSchema = Type.Object(
  {
    version: Type.Literal(1),
    ...identity,
    revision,
    name,
    services: Type.Array(
      Type.Object(
        { ...service, ...serviceLayout, operations: Type.Array(sourceOperation) },
        strict,
      ),
      { minItems: 1, maxItems: 50 },
    ),
  },
  strict,
);
export type ApiCenterProject = Static<typeof ApiCenterProjectSchema>;

// Scenarios have their own revision and never travel with a snapshot or execution manifest.
export const ApiScenarioSchema = Type.Object(
  {
    version: Type.Literal(1),
    ...identity,
    serviceId: id,
    operationKey: id,
    contractDigest: digest,
    scenarioId: id,
    revision,
    name,
    outcome: Type.Union([
      Type.Object(
        {
          kind: Type.Literal('response'),
          status: Type.Integer({ minimum: 200, maximum: 599 }),
          mediaType: Type.Optional(mediaType),
          body: Type.Optional(Type.String({ maxLength: 65536 })),
          headers: Type.Optional(
            Type.Array(
              Type.Object(
                {
                  name: Type.String({ pattern: '^[A-Za-z][A-Za-z0-9-]{0,63}$' }),
                  value: Type.String({ maxLength: 512, pattern: '^[ -~]*$' }),
                },
                strict,
              ),
              { maxItems: 16 },
            ),
          ),
        },
        strict,
      ),
      Type.Object(
        {
          kind: Type.Union([
            Type.Literal('timeout'),
            Type.Literal('network'),
            Type.Literal('cancelled'),
          ]),
        },
        strict,
      ),
    ]),
  },
  strict,
);
export type ApiScenario = Static<typeof ApiScenarioSchema>;

const baseline = {
  projectId: Type.String({ pattern: '^project_[A-Za-z0-9_-]+$', maxLength: 64 }),
  snapshotId: id,
  revision,
};
const policy = Type.Object(
  {
    dataPath: Type.Optional(pointer),
    messagePath: Type.Optional(pointer),
    success: Type.Optional(
      Type.Object(
        {
          path: pointer,
          values: Type.Array(Type.Union([Type.String(), Type.Number(), Type.Boolean()]), {
            minItems: 1,
            maxItems: 32,
          }),
        },
        strict,
      ),
    ),
  },
  strict,
);
const target = {
  auth: Type.Union([Type.Literal('none'), Type.Literal('inherit')]),
  endpoints: Type.Array(
    Type.Object(
      { environmentId: id, baseUrl: Type.String({ minLength: 1, maxLength: 2048 }) },
      strict,
    ),
  ),
  responsePolicy: policy,
};

// Only the selected operations and their dependencies are copied. Dropping source detaches a copy.
export const ApiSnapshotSchema = Type.Object(
  {
    version: Type.Literal(1),
    ...baseline,
    services: Type.Array(
      Type.Object(
        {
          ...service,
          ...target,
          // Selection removes source-only metadata, so its digest can differ from the installed operation.
          source: Type.Optional(
            Type.Object(
              {
                ...identity,
                serviceId: id,
                revision,
                contracts: Type.Array(
                  Type.Object({ operationKey: id, contractDigest: digest }, strict),
                  { minItems: 1 },
                ),
              },
              strict,
            ),
          ),
          operations: Type.Array(Type.Object({ ...operation.properties, apiId: id }, strict), {
            minItems: 1,
          }),
        },
        strict,
      ),
    ),
  },
  strict,
);
export type ApiSnapshot = Static<typeof ApiSnapshotSchema>;

const capability = Type.Union([
  Type.Object({ supported: Type.Literal(true) }, strict),
  Type.Object({ supported: Type.Literal(false), code: id, pointer, message: name }, strict),
]);
const field = Type.Object(
  {
    path: pointer,
    required: Type.Boolean(),
    type: Type.Union(
      (
        ['string', 'number', 'integer', 'boolean', 'object', 'array', 'null', 'unknown'] as const
      ).map((value) => Type.Literal(value)),
    ),
  },
  strict,
);
const response = {
  status: Type.String({ pattern: '^(?:[1-5](?:[0-9]{2}|XX)|default)$' }),
  mediaType: Type.Optional(mediaType),
};
const dependency = {
  apiId: id,
  serviceId: id,
  contractDigest: digest,
  method: Type.String({ pattern: "^[!#$%&'*+.^_`|~0-9A-Za-z-]+$", maxLength: 64 }),
  path: Type.String({ pattern: '^/(?!/)[^?#\\\\\\s]*$', maxLength: 1024 }),
};
const parameter = {
  in: Type.Union(
    (['path', 'query', 'querystring', 'header', 'cookie'] as const).map((value) =>
      Type.Literal(value),
    ),
  ),
  name,
  required: Type.Boolean(),
  type: field.properties.type,
};
const body = { mediaType, required: Type.Boolean() };

export const ApiBindingDescriptionSchema = Type.Object(
  {
    version: Type.Literal(1),
    ...baseline,
    operations: Type.Array(
      Type.Object(
        {
          ...dependency,
          name,
          capabilities: Type.Object(
            { document: capability, debug: capability, execute: capability },
            strict,
          ),
          parameters: Type.Array(Type.Object(parameter, strict)),
          bodies: Type.Array(Type.Object({ ...body, fields: Type.Array(field) }, strict)),
          // Output paths are relative to result.data after application response extraction.
          responses: Type.Array(Type.Object({ ...response, fields: Type.Array(field) }, strict)),
        },
        strict,
      ),
    ),
  },
  strict,
);
export type ApiBindingDescription = Static<typeof ApiBindingDescriptionSchema>;

// Runtime receives no document, source identity, examples or scenario configuration.
export const ApiExecutionManifestSchema = Type.Object(
  {
    version: Type.Literal(1),
    ...baseline,
    services: Type.Array(Type.Object({ serviceId: id, ...target }, strict)),
    operations: Type.Array(
      Type.Object(
        {
          ...dependency,
          parameters: Type.Array(
            Type.Object(
              { ...parameter, style: Type.Optional(name), explode: Type.Optional(Type.Boolean()) },
              strict,
            ),
          ),
          bodies: Type.Array(
            Type.Object(
              {
                ...body,
                fields: Type.Optional(Type.Array(field)),
                encoding: Type.Union([
                  Type.Literal('json'),
                  Type.Literal('form'),
                  Type.Literal('multipart'),
                ]),
              },
              strict,
            ),
          ),
          responses: Type.Array(
            Type.Object(
              {
                ...response,
                decoder: Type.Union([
                  Type.Literal('json'),
                  Type.Literal('text'),
                  Type.Literal('empty'),
                ]),
              },
              strict,
            ),
            { minItems: 1 },
          ),
        },
        strict,
      ),
    ),
  },
  strict,
);
export type ApiExecutionManifest = Static<typeof ApiExecutionManifestSchema>;
