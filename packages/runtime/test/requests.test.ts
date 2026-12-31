import { it, expect, vi } from 'vitest';
import { defaultApplicationConfig, type ApiExecutionManifest } from '@origamix/shared';
import { createRequestClient, type RequestTransport } from '../src';

const api: ApiExecutionManifest = {
  version: 1,
  projectId: 'project_demo',
  revision: 1,
  snapshotId: 'forms',
  services: [
    {
      serviceId: 'files',
      auth: 'inherit',
      responsePolicy: {},
      endpoints: [{ environmentId: 'default', baseUrl: 'https://files.test/api' }],
    },
  ],
  operations: [
    {
      apiId: 'submit',
      serviceId: 'files',
      contractDigest: 'a'.repeat(64),
      path: '/submit',
      method: 'POST',
      parameters: [],
      bodies: [
        {
          required: true,
          mediaType: 'application/x-www-form-urlencoded',
          encoding: 'form',
          fields: [{ path: '/name', type: 'string', required: true }],
        },
        { required: true, mediaType: 'multipart/form-data', encoding: 'multipart' },
      ],
      responses: [{ status: '2XX', mediaType: 'text/plain', decoder: 'text' }],
    },
  ],
};

it('validates the selected encoding before dispatch and keeps live credentials out of injected transports', async () => {
  const transport = vi.fn<RequestTransport>(async () => new Response('已保存'));
  const config = defaultApplicationConfig();
  config.auth.enabled = true;
  const client = createRequestClient(config, { api, transport });
  client.auth.setToken('fixture');
  const mediaType = 'application/x-www-form-urlencoded';
  expect(await client.apiRequest('submit', { body: {} })).toMatchObject({ kind: 'configuration' });
  expect(await client.apiRequest('submit', { mediaType, body: { name: 42 } })).toMatchObject({
    kind: 'configuration',
  });
  expect(transport).not.toHaveBeenCalled();
  expect(await client.apiRequest('submit', { mediaType, body: { name: 'A & B' } })).toMatchObject({
    ok: true,
    data: '已保存',
  });
  expect(String(transport.mock.calls[0]![1].body)).toBe('name=A+%26+B');
  expect(transport.mock.calls[0]![2]).toBe('submit');
  await client.apiRequest('submit', { mediaType: 'multipart/form-data', body: { name: 'A' } });
  const form = transport.mock.calls[1]![1];
  expect(form.body).toBeInstanceOf(FormData);
  expect(new Headers(form.headers).has('content-type')).toBe(false);
  await client.request('https://files.test/api/custom');
  for (const [, init] of transport.mock.calls) {
    expect(new Headers(init.headers).has('authorization')).toBe(false);
    expect(init.credentials).toBe('omit');
  }
  client.dispose();
});

it('stops waiting for an uncooperative transport on cancellation without resending a write', async () => {
  const transport = vi.fn<RequestTransport>(() => new Promise(() => {}));
  const client = createRequestClient(undefined, { api, transport });
  const controller = new AbortController();
  const pending = client.apiRequest(
    'submit',
    { mediaType: 'multipart/form-data', body: {} },
    controller.signal,
  );
  controller.abort();
  expect(await pending).toMatchObject({ ok: false, kind: 'cancelled', status: 0 });
  expect(transport).toHaveBeenCalledTimes(1);
  client.dispose();
});
