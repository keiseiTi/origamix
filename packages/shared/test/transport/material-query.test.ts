import { Check } from '@sinclair/typebox/value';
import { expect, it } from 'vitest';
import { MaterialQuerySchema } from '@/material/package';

it('accepts catalog filters and rejects invalid cursors or client-selected owners', () => {
  expect(Check(MaterialQuerySchema, {})).toBe(true);
  expect(
    Check(MaterialQuerySchema, {
      query: '订单',
      after: 'order@1.0.0',
      kind: 'schema',
      includeBuiltin: false,
    }),
  ).toBe(true);
  for (const filter of [
    { after: '' },
    { query: 'a'.repeat(166) },
    { kind: 'script' },
    { includeBuiltin: 'true' },
    { workspaceId: 'other' },
  ])
    expect(Check(MaterialQuerySchema, filter)).toBe(false);
});
