import { expect, it, vi } from 'vitest';
import { emptyProjectApi, type ApiImportPreview } from '@origamix/shared';
import { matchImports, mergeImports, changes } from '@/features/api-center/changes';
import { readSpecUrl } from '@/services/api-catalog';

const sample: ApiImportPreview = {
  operations: [
    { method: 'GET', name: '详情', operationId: 'detail', path: '/patients/{id}', tags: ['患者'] },
  ],
  warnings: [],
  failures: [],
};
it('reuses identity within one source, keeps other services separate and protects partial imports', () => {
  const doc = emptyProjectApi('project_test');
  const { rows } = matchImports(doc, 'a', 'one', sample);
  const first = mergeImports(doc, rows, new Map([[0, '']]), new Set());
  const apiId = first.operations[0]!.apiId;
  expect(matchImports(first, 'a', 'one', sample).rows[0]?.state).toBe('未变化');
  expect(matchImports(first, 'b', 'one', sample).rows[0]?.state).toBe('新增');
  expect(matchImports(first, 'a', 'two', sample).rows[0]?.state).toBe('冲突');
  const changed = { ...sample, operations: [{ ...sample.operations[0]!, path: '/people/{id}' }] };
  const update = matchImports(first, 'a', 'one', changed);
  expect(update.rows[0]?.previous?.apiId).toBe(apiId);
  const merged = mergeImports(first, update.rows, new Map([[0, apiId]]), new Set());
  expect(changes(first, merged)).toMatchObject([{ state: '修改', id: apiId }]);
  expect(
    matchImports(first, 'a', 'one', { ...sample, operations: [], failures: ['error'] }).removed,
  ).toEqual([]);
  expect(matchImports(first, 'a', 'one', { ...sample, operations: [] }).removed).toEqual(
    first.operations,
  );
});
it('requires a decision when identity and path point at different existing operations', () => {
  const doc = emptyProjectApi('project_test');
  const base = { ...sample.operations[0]!, serviceId: 'a', source: 'one' };
  doc.operations = [
    { ...base, apiId: 'first', path: '/first' },
    { ...base, apiId: 'second', operationId: 'other' },
  ];
  const { rows, removed } = matchImports(doc, 'a', 'one', sample);
  expect(rows[0]?.state).toBe('冲突');
  expect(rows[0]?.choices.map((o) => o.apiId)).toEqual(['first', 'second']);
  expect(removed).toEqual([]);
  expect(mergeImports(doc, rows, new Map(), new Set())).toEqual(doc);
});

it('fetches a public spec without credentials or redirects, and caps streamed bytes', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('yaml'))
    .mockResolvedValueOnce(new Response('a'.repeat(1048577)));
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('window', { location: { origin: 'https://app.example.com' } });
  try {
    for (const value of [
      'http://example.com',
      'https://user:pass@example.com',
      'https://app.example.com/api',
      'https://example.com/?token=secret',
    ])
      await expect(readSpecUrl(value)).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
    expect(await readSpecUrl('https://example.com/doc')).toBe('yaml');
    expect(fetch).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
      }),
    );
    await expect(readSpecUrl('https://example.com/large')).rejects.toThrow('文件导入');
  } finally {
    vi.unstubAllGlobals();
  }
});
