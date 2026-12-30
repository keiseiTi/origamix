import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { expect, it } from 'vitest';
import { reviewApiDraft } from '@origamix/server/api-draft-review';
import type { ApiDraft } from '@origamix/api-core';

it('compares the browser bundle with the independent Server review, including blocked responses', async ({
  onTestFinished,
}) => {
  const outDir = await mkdtemp(join(tmpdir(), 'api-preview-'));
  onTestFinished(() => rm(outDir, { recursive: true, force: true }));
  await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      outDir,
      lib: {
        entry: 'src/features/api-center/preview-api-draft.ts',
        formats: ['es'],
        fileName: () => 'preview.mjs',
      },
    },
  });
  const { previewApiDraft }: typeof import('@/features/api-center/preview-api-draft') =
    await import(/* @vite-ignore */ join(outDir, 'preview.mjs'));
  const draft: ApiDraft = {
    version: 1,
    projectId: 'project_sample',
    snapshotId: 'snapshot',
    revision: 1,
    services: [
      {
        serviceId: 'clinic',
        name: '门诊',
        auth: 'none',
        responsePolicy: {},
        endpoints: [{ environmentId: 'test', baseUrl: '/patients' }],
        models: [],
        operations: [
          {
            apiId: 'list',
            operationKey: 'patients',
            revision: 1,
            pointer: '/paths/~1patients/get',
          },
        ],
        document: {
          openapi: '3.2.1',
          paths: { '/patients': { get: { responses: { '204': { description: '无结果' } } } } },
        },
      },
    ],
  };
  const target = { methods: ['GET'], encodings: [], queryString: false };
  const host = { debug: target, execute: target };
  const { preview } = await previewApiDraft(draft, host);
  expect(preview.manifest.operations).toHaveLength(1);
  const initial = await reviewApiDraft(draft, host, JSON.parse(JSON.stringify(preview)));
  expect(initial.compiled).toEqual(preview);

  const next = structuredClone(draft);
  next.services[0]!.endpoints[0]!.baseUrl = 'https://new.example.invalid';
  next.services[0]!.document.paths = {
    '/patients': { get: { responses: { '400': { content: { 'application/xml': {} } } } } },
  };
  const app = await previewApiDraft(next, host, preview.snapshot);
  expect(app.preview.diagnostics[0]?.pointer).toContain('/400/content/application~1xml');
  expect(app.preview.manifest.operations).toEqual([]);
  const review = await reviewApiDraft(next, host, app.preview, preview.snapshot);
  expect(review.compiled).toEqual(app.preview);
  expect(review.changes).toEqual(app.changes);
  expect(review.requiresAuthorization).toBe(true);
  await expect(reviewApiDraft(next, host, preview)).rejects.toThrow('重新预览');
});
