import { createServer } from 'node:http';
import { once } from 'node:events';
import { preview } from 'vite';
import { verifyStandaloneProject } from '../../../scripts/verify-standalone-project.ts';
import type { OpenProjectResult } from '@origamix/shared';
import { startServer } from '@origamix/server/runtime';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { strFromU8, unzipSync } from 'fflate';
import { nanoid } from 'nanoid';
import { deleteWebTestProject, loginWebTest, startWebTestBackend } from './helpers/web-backend.ts';

const mysqlUrl = process.env.ORIGAMIX_TEST_MYSQL_URL;
if (!mysqlUrl) throw new Error('Set ORIGAMIX_TEST_MYSQL_URL to a disposable MySQL database');
const root = fileURLToPath(new URL('../', import.meta.url));
const stateDirectory = await mkdtemp(join(tmpdir(), 'origamix-mysql-web-'));
const origin = new URL('http://127.0.0.1:5193');
const password = 'origamix-web-mysql-test-password';
const options = {
  origin,
  password,
  rendererDirectory: join(root, 'dist'),
};
let host: Awaited<ReturnType<typeof startWebTestBackend>> | undefined;
let cookie = '';
let projectId: string | undefined;

const login = async () => {
  ({ cookie } = await loginWebTest(origin, password));
};

const postResponse = (path: string, data: object) =>
  fetch(new URL(`/api/v1${path}`, origin), {
    method: 'POST',
    headers: { Cookie: cookie, Origin: origin.origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
const post = async <T>(path: string, data: object, expected = 200): Promise<T> => {
  const response = await postResponse(path, data);
  const envelope = await response.json();
  assert.equal(response.status, expected, JSON.stringify(envelope));
  assert.equal(envelope.success, response.ok);
  return envelope.data as T;
};

type Project = { id: string; path: string; pages?: { id: string }[] };
type Working = {
  revisionId: string;
  workingVersion: number;
  workingHash: string;
  savedSchemaHash: string;
  schema: {
    layout: { root: string };
    elements: Record<string, { props: { height?: number } }>;
  };
};

const pages: number[] = [];
const clinic = createServer((request, response) => {
  const match = /^\/patients\?page=([1-5])$/.exec(request.url ?? '');
  if (
    !match ||
    request.method !== 'GET' ||
    request.headers.cookie ||
    request.headers.authorization
  ) {
    response.writeHead(400).end();
    return;
  }
  const page = Number(match[1]);
  // The workbench debugger uses these inputs before the two real table queries.
  response.setHeader('access-control-allow-origin', '*');
  if (page === 3) {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ code: 1, data: null }));
    return;
  }
  if (page === 4) {
    response.writeHead(204).end();
    return;
  }
  if (page === 5) {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.flushHeaders();
    const timer = setTimeout(() => response.end('{"code":0,"data":null}'), 5000);
    response.on('close', () => clearTimeout(timer));
    return;
  }
  pages.push(page);
  console.info('Patient fixture request', page);
  response.writeHead(200, {
    'content-type': 'application/json',
  });
  response.end(
    JSON.stringify({
      code: 0,
      data: { total: 2, records: [{ id: page, name: page === 1 ? '样例甲' : '样例乙' }] },
    }),
  );
});
try {
  clinic.listen(0, '127.0.0.1');
  await once(clinic, 'listening');
  const address = clinic.address();
  assert.ok(address && typeof address === 'object');
  host = await startWebTestBackend(mysqlUrl, options);
  await login();
  const project = await post<Project>(
    '/projects/create',
    {
      name: `Web MySQL integration ${nanoid(6)}`,
      code: `web-test-${nanoid(12).toLowerCase().replaceAll('_', 'a').replaceAll('-', 'b')}`,
      pageDirectory: 'pages',
    },
    201,
  );
  projectId = project.id;
  assert.equal(project.path, undefined);
  const page = await post<{ id: string }>(
    '/pages/create',
    {
      projectId,
      name: '编辑检查',
      slug: 'editing',
    },
    201,
  );
  const scope = { projectId, pageId: page.id };
  const initial = await post<Working>('/pages/working-state/get', scope);
  const update = (height: number, baseWorkingVersion: number) => ({
    ...scope,
    baseWorkingVersion,
    operations: [
      { operation: 'updateElementProps', elementId: initial.schema.layout.root, set: { height } },
    ],
  });
  const edited = await post<Working>(
    '/pages/working-operations/apply',
    update(321, initial.workingVersion),
  );
  assert.equal(edited.workingVersion, initial.workingVersion + 1);
  assert.equal(edited.revisionId, initial.revisionId);
  await post('/pages/working-operations/apply', update(999, initial.workingVersion), 409);
  await post(
    '/pages/working-operations/apply',
    {
      ...scope,
      baseWorkingVersion: edited.workingVersion,
      operations: [
        {
          operation: 'addElement',
          parentId: initial.schema.layout.root,
          elementId: 'bad_material',
          element: { type: 'not_a_material', props: {} },
        },
      ],
    },
    422,
  );
  assert.deepEqual(await post<Working>('/pages/working-state/get', scope), {
    ...edited,
    schemaHash: edited.workingHash,
  });

  const saved = await post<Working>('/pages/revisions/save', {
    ...scope,
    expectedWorkingVersion: edited.workingVersion,
  });
  assert.notEqual(saved.revisionId, initial.revisionId);
  assert.equal(saved.workingHash, saved.savedSchemaHash);

  const firstExport = await postResponse('/projects/export/zip', { projectId });
  assert.equal(firstExport.status, 200);
  assert.equal(firstExport.headers.get('content-type'), 'application/zip');
  assert.match(
    firstExport.headers.get('content-disposition') ?? '',
    /^attachment; filename="web-test-.*\.zip"$/,
  );
  const pending = unzipSync(new Uint8Array(await firstExport.arrayBuffer()));
  assert.equal(JSON.parse(strFromU8(pending['origamix.project.json'])).projectId, projectId);
  const savedSchema = JSON.parse(
    strFromU8(pending['src/pages/editing/schema.json']),
  ) as Working['schema'];
  assert.equal(savedSchema.elements[savedSchema.layout.root].props.height, 321);
  const desktopOpen = await fetch(new URL('/api/v1/projects/open', origin), {
    method: 'POST',
    headers: { Cookie: cookie, Origin: origin.origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ directoryGrantId: 'desktop-only' }),
  });
  assert.equal(desktopOpen.status, 404);
  const draft = await post<Working>(
    '/pages/working-operations/apply',
    update(425, saved.workingVersion),
  );
  await host.close();
  host = undefined;

  host = await startWebTestBackend(mysqlUrl, options);
  await post('/projects/list', {}, 401);
  await post('/projects/export/zip', { projectId }, 401);
  await login();
  const projects = await post<Project[]>('/projects/list', {});
  assert.ok(
    projects.some((item) => item.id === projectId && item.pages?.some(({ id }) => id === page.id)),
  );
  assert.deepEqual(await post<Working>('/pages/working-state/get', scope), {
    ...draft,
    schemaHash: draft.workingHash,
  });
  await post('/projects/export/zip', { projectId }, 409);
  const report = await post<{ disposition: string }>('/pages/runtime-reports/report', {
    ...scope,
    version: '1',
    revisionId: draft.revisionId,
    workingVersion: draft.workingVersion,
    workingHash: draft.workingHash,
    previewId: 'preview_mysql_check',
    reportSequence: 1,
    outcome: 'success',
    observedAt: new Date().toISOString(),
    diagnostics: [],
  });
  assert.equal(report.disposition, 'accepted');
  const revision = await post<Working>('/pages/revisions/schema/get', {
    ...scope,
    revisionId: saved.revisionId,
  });
  assert.equal(revision.schema.elements[revision.schema.layout.root].props.height, 321);
  const restored = await post<Working>('/pages/revisions/restore', {
    ...scope,
    revisionId: initial.revisionId,
    expectedWorkingVersion: draft.workingVersion,
  });
  assert.equal(restored.revisionId, saved.revisionId);
  assert.equal(restored.workingHash, initial.workingHash);

  await post('/pages/revisions/save', {
    ...scope,
    expectedWorkingVersion: restored.workingVersion,
  });
  const archive = join(stateDirectory, 'export.zip');
  const browser = await promisify(execFile)(
    'pnpm',
    [
      '--filter',
      '@origamix/desktop',
      'test:main',
      '--web',
      origin.origin,
      password,
      projectId,
      archive,
      'http://127.0.0.1:' + address.port,
    ],
    { cwd: join(root, '../..'), timeout: 75000 },
  );
  process.stdout.write(browser.stdout);
  assert.deepEqual(pages, [1, 2]);
  for (const content of Object.values(unzipSync(await readFile(archive))))
    assert.ok(!Buffer.from(content).includes('SCENE_ONLY_05'), '场景标记不能进入源码包');
  const extracted = join(stateDirectory, 'extracted');
  await mkdir(extracted);
  await promisify(execFile)('unzip', ['-q', archive, '-d', extracted]);
  const beforeExportEdit = await post<Working>('/pages/working-state/get', scope);
  const beforeExportHistory = await post('/pages/revisions/list', scope);
  const desktop = await startServer({
    databasePath: join(stateDirectory, 'desktop.db'),
    templatePath: extracted,
    desktopToken: 'desktop-fixture',
    serviceInstanceId: 'desktop-fixture-instance',
    port: 0,
  });
  try {
    desktop.registerGrant('grant-extracted', extracted);
    const local = async <T>(path: string, body: object): Promise<T> => {
      const response = await fetch(`http://127.0.0.1:${desktop.port}/api/v1${path}`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer desktop-fixture',
          'X-Origamix-Service': 'desktop-fixture-instance',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      const payload = await response.json();
      assert.ok(response.ok && payload.success, JSON.stringify(payload));
      return payload.data;
    };
    const opened = await local<OpenProjectResult>('/projects/open', {
      directoryGrantId: 'grant-extracted',
    });
    assert.equal(opened.status, 'opened');
    if (opened.status !== 'opened') throw new Error('Desktop did not register the ZIP project');
    assert.equal(opened.project.id, projectId);
    assert.deepEqual(await readdir(extracted).then((files) => files.includes('.origamix')), false);
    const imported = await local<Working>('/pages/working-state/get', scope);
    assert.equal(imported.workingHash, beforeExportEdit.workingHash);
    const file = join(extracted, 'src/pages/editing/schema.json');
    const original = await readFile(file, 'utf8');
    const edited = await local<Working>(
      '/pages/working-operations/apply',
      update(632, imported.workingVersion),
    );
    const checkpoint = await local<Working>('/pages/revisions/save', {
      ...scope,
      expectedWorkingVersion: edited.workingVersion,
    });
    assert.equal(await readFile(file, 'utf8'), original);
    await local('/pages/apply', {
      ...scope,
      expectedRevisionId: checkpoint.revisionId,
      expectedWorkingVersion: checkpoint.workingVersion,
      clientRequestId: 'apply-extracted-zip',
    });
    const applied = JSON.parse(await readFile(file, 'utf8')) as Working['schema'];
    assert.equal(applied.elements[applied.layout.root].props.height, 632);
    assert.deepEqual(await post<Working>('/pages/working-state/get', scope), beforeExportEdit);
    assert.deepEqual(await post('/pages/revisions/list', scope), beforeExportHistory);
  } finally {
    await desktop.close();
  }
  await login();
  await deleteWebTestProject(origin, cookie, projectId);
  projectId = undefined;
  await host.close();
  host = undefined;
  await verifyStandaloneProject(extracted, join(stateDirectory, 'archives'));
  const assets = join(extracted, 'dist/assets');
  const scripts = (await readdir(assets)).filter((file) => file.endsWith('.js'));
  assert.ok(scripts.length > 0);
  for (const file of scripts) {
    const script = await readFile(join(assets, file), 'utf8');
    assert.doesNotMatch(script, /SCENE_ONLY_05|synthetic-token/, file);
  }
  const deployed = await preview({
    root: extracted,
    configFile: false,
    preview: { host: '127.0.0.1', port: 0 },
  });
  try {
    const site = deployed.resolvedUrls?.local[0];
    assert.ok(site);
    await promisify(execFile)(
      'pnpm',
      [
        '--filter',
        '@origamix/desktop',
        'test:main',
        '--web',
        new URL('/home', site).href,
        'standalone',
      ],
      { cwd: join(root, '../..'), timeout: 50000 },
    );
    assert.deepEqual(pages, [1, 2, 1, 2]);
    console.info(
      'Chromium preview and standalone both rendered 样例甲 then 样例乙 via GET /patients?page=1,2 with the center offline during standalone execution.',
    );
  } finally {
    await deployed.close();
  }
  console.info(
    'MySQL Web test passed: project/page creation, versioned editing, restart recovery, Chromium preview, ZIP export, desktop Apply and standalone build.',
  );
} finally {
  try {
    if (host && projectId) {
      await login();
      await deleteWebTestProject(origin, cookie, projectId);
    }
  } finally {
    clinic.close();
    await host?.close();
    await rm(stateDirectory, { recursive: true, force: true });
  }
}
