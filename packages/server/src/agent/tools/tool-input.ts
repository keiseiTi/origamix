import { Type, type Static, type TSchema } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
import { invalid } from '../../errors';

export const strictObject = <T extends Record<string, TSchema>>(properties: T) =>
  Type.Object(properties, { additionalProperties: false });

export const assertInput = <T extends TSchema>(
  schema: T,
  input: unknown,
  message = '只读工具参数无效',
): Static<T> => {
  if (!Check(schema, input)) throw invalid(message);
  return input;
};
