import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { startWebServer } from '@origamix/server/web-runtime';

export const startWebTestBackend = async (
  mysqlUrl: string,
  productionWeb?: Parameters<typeof startWebServer>[0]['productionWeb'],
) => {
  const directory = new URL('../../../../dist/web-template/', import.meta.url);
  const { version, sha256, file } = JSON.parse(
    await readFile(new URL('manifest.json', directory), 'utf8'),
  );
  const token = randomUUID();
  const serviceInstanceId = randomUUID();
  const backend = await startWebServer({
    mysqlUrl,
    port: productionWeb ? Number(productionWeb.origin.port) : undefined,
    productionWeb,
    auth: { token, serviceInstanceId },
    templateDownload: { version, sha256, body: await readFile(new URL(file, directory)) },
  });
  return {
    upstream: { port: backend.port, token, serviceInstanceId },
    close: backend.close,
  };
};

export const loginWebTest = async (origin: URL, password: string) => {
  const response = await fetch(new URL('/auth/login', origin), {
    redirect: 'manual',
    method: 'POST',
    headers: { Origin: origin.origin },
    body: new URLSearchParams({ password }),
  });
  assert.equal(response.status, 303);
  const issued = response.headers.get('set-cookie');
  assert.ok(issued);
  return { issued, cookie: issued.split(';')[0] };
};

export const deleteWebTestProject = async (origin: URL, cookie: string, projectId: string) => {
  const response = await fetch(new URL('/api/v1/projects/delete', origin), {
    method: 'POST',
    headers: { Cookie: cookie, Origin: origin.origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId }),
  });
  assert.equal(response.status, 200, await response.text());
};
