import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { debugBody, readDebugResponse, redact, safeUrl } from '@/features/api-library/debug-http';
import { readSpec } from '@/features/api-library/read-spec';

const read = (url: string) => readSpec(url, new AbortController().signal);
const specUrl = 'https://docs.example/spec.yaml';

beforeEach(() => {
  vi.stubGlobal('location', new URL('https://studio.example/'));
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('rejects non-public spec addresses before sending a request', async () => {
  for (const url of [
    'https://studio.example/spec',
    'http://docs.example/spec',
    'https://user:password@docs.example/spec',
    specUrl + '?key=secret',
    specUrl + '#section',
  ]) {
    await expect(read(url)).rejects.toThrow('公开 HTTPS');
  }
  expect(fetch).not.toHaveBeenCalled();
});

it('fetches public specs without workbench credentials or redirects', async () => {
  vi.mocked(fetch).mockResolvedValue(new Response('title: 门诊'));
  expect(await read(specUrl)).toBe('title: 门诊');
  expect(fetch).toHaveBeenCalledWith(
    new URL(specUrl),
    expect.objectContaining({
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    }),
  );
});

it('caps the actual UTF-8 bytes even without a content length header', async () => {
  vi.mocked(fetch).mockResolvedValue(new Response('门诊'.repeat(180000)));
  await expect(read(specUrl)).rejects.toThrow('1 MiB');
});

it('previews repeated form fields without showing secret values', () => {
  for (const form of [new FormData(), new URLSearchParams()]) {
    form.append('q', 'first');
    form.append('q', 'second');
    form.append('token', 'sensitive');
    expect(debugBody(form)).toEqual([
      ['q', 'first'],
      ['q', 'second'],
      ['token', '***'],
    ]);
  }
  expect(safeUrl('https://docs.example/?key=sensitive')).not.toContain('sensitive');
});

it('preserves HTTP status and masks a credential split by the display limit', async () => {
  const body = JSON.stringify({ token: 'sensitive'.repeat(10000) });
  const { text, response } = await readDebugResponse(new Response(body, { status: 401 }));
  expect(response.status).toBe(401);
  expect(text).toHaveLength(65537);
  expect(await response.text()).toBe(text);
  expect(redact(text)).not.toContain('sensitive');
});
