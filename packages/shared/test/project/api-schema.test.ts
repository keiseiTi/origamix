import { it, expect } from 'vitest';
import { isApiSchema } from '@/project/api-catalog';
it('checks nested API fields and rejects unsafe references even in annotations', () => {
  const field = { type: ['string', 'null'], minLength: 0 };
  expect(isApiSchema({ properties: { title: field }, additionalProperties: false })).toBe(true);
  expect(isApiSchema({ properties: { title: { ...field, minLength: -1 } } })).toBe(false);
  expect(isApiSchema({ items: { oneOf: [field, { type: [] }] } })).toBe(false);
  expect(isApiSchema({ example: { $ref: 'external' } })).toBe(false);
});
