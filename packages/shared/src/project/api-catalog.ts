import { Type, type Static } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
import { HyperValueSchema } from '../flow/hyper-value.ts';

const strict = { additionalProperties: false } as const;
const id = Type.String({ pattern: '^[A-Za-z][A-Za-z0-9_-]{0,63}$' });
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
