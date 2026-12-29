import { isSafePropertyKey } from '@/json';
import { describe, expect, it } from 'vitest';
import { HyperValueSchema } from '@/flow/hyper-value';

import { Value } from '@sinclair/typebox/value';
import { getFlowNodeManifest } from '@/flow/flow-node-manifest';

describe('flow node configuration contract', () => {
  it('accepts request configuration and rejects unsupported methods and fields', () => {
    const manifest = getFlowNodeManifest('interfaceRequest')!;
    const request = {
      ...manifest.defaultProps,
      url: { type: 'string', value: 'https://example.com/items' },
    };
    expect(Value.Check(manifest.propsSchema, request)).toBe(true);
    expect(Value.Check(manifest.propsSchema, { ...request, method: 'trace' })).toBe(false);
    expect(Value.Check(manifest.propsSchema, { ...request, url: 123 })).toBe(false);
    expect(
      Value.Check(manifest.propsSchema, { ...request, headers: { type: 'json', value: {} } }),
    ).toBe(false);
    expect(Value.Check(manifest.propsSchema, { ...request, credentials: 'include' })).toBe(true);
    expect(Value.Check(manifest.propsSchema, { ...request, credentials: 'platform' })).toBe(false);
  });

  it('accepts typed values and function bindings and rejects invalid envelopes', () => {
    expect(
      Value.Check(HyperValueSchema, { type: 'contextValue', value: 'result.request.data.items' }),
    ).toBe(true);
    expect(
      Value.Check(HyperValueSchema, {
        type: 'function',
        value: { params: [{ name: 'items', value: 'global.items' }], body: 'return items.length;' },
      }),
    ).toBe(true);
    expect(Value.Check(HyperValueSchema, { type: 'number', value: '123' })).toBe(false);
    expect(
      Value.Check(HyperValueSchema, { type: 'function', value: { params: [], body: 123 } }),
    ).toBe(false);
    expect(
      Value.Check(HyperValueSchema, { type: 'expression', value: '1 + 2', credentials: 'host' }),
    ).toBe(false);
  });
});

it('rejects prototype path segments without rejecting ordinary property names', () => {
  for (const key of ['__proto__', 'constructor', 'prototype'])
    expect(isSafePropertyKey(key)).toBe(false);
  for (const key of ['name', 'constructorName', 'prototypeId'])
    expect(isSafePropertyKey(key)).toBe(true);
});
