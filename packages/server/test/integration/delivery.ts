import { checkPageAssets } from '../../src/projects/shared/project-assets';
import { patientInstallation } from '../fixtures/api-center/delivery';
import { readDesktopSnapshot } from '../../src/projects/desktop/load-project-api';
import {
  bindPatientActions,
  patientApi,
  patientServices,
  patientDetail,
} from '../fixtures/patients';
import { measureProject } from './project-baseline';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { unzipSync } from 'fflate';
import { antdBlocks } from '@origamix/materials/antd/manifest';
import {
  defaultApplicationConfig,
  isMaterialPackage,
  codeType,
  resolveMaterial,
  schemaMaterial,
  instantiateBlock,
  resolveRuntimePage,
} from '@origamix/shared';
import { prepareWebTemplate } from '../../scripts/template-download';
import { ApplicationDatabase } from '../../src/database/database';
import {
  createProjectApplyService,
  ProjectService,
} from '../../src/projects/desktop/project-service';
import { ProjectRepository } from '../../src/projects/desktop/project-repository';
import { ProjectManifestStore } from '../../src/projects/desktop/project-manifest-store';
import {
  buildProjectSnapshot,
  captureProjectExport,
} from '../../src/projects/export/project-export-snapshot';
import { buildProjectZip } from '../../src/projects/export/project-export-zip';
import {
  getWorkingSchemaState,
  saveWorkingRevision,
  restoreRevisionToWorking,
} from '../../src/schema/schema-service';
import { retainWorkingFixture } from '../helpers/retain-working-fixture';

const tmp = await mkdtemp(join(tmpdir(), 'origamix-delivery-'));
const template = fileURLToPath(new URL('../../../template', import.meta.url));
const source = new ApplicationDatabase(':memory:');
const target = new ApplicationDatabase(':memory:');
try {
  const service = new ProjectService(new ProjectRepository(source), template);
  service.registerGrant('parent', tmp);
  const project = await service.createProject({
    name: 'Delivery',
    code: 'delivery',
    directoryGrantId: 'parent',
  });
  const page = await service.createPage(project.id, { name: 'Home', slug: 'home' });
  const ref = {
    projectPath: project.path,
    pageId: page.id,
    slug: page.slug,
    relativePath: page.relativePath,
  };
  const initial = await getWorkingSchemaState(ref);
  const widget: unknown = process.env.ORIGAMIX_TEST_WIDGET
    ? JSON.parse(await readFile(process.env.ORIGAMIX_TEST_WIDGET, 'utf8'))
    : {
        name: 'sales-card',
        title: 'Sales',
        version: '1.0.0',
        description: '',
        kind: 'umd',
        source: 'globalThis.OrigamixMaterial={mount(root,p){root.textContent=p.title}}',
        settings: '{"title":"Sales"}',
      };
  assert.ok(isMaterialPackage(widget) && widget.kind === 'umd');
  const items = [
    widget,
    schemaMaterial(
      antdBlocks.find((b) => b.id === 'basic-list')!,
      '1.0.0',
    ),
  ];
  let schema = initial.schema;
  let count = 0;
  const next = () => 'item_' + ++count;
  for (const item of items) {
    await service.installMaterial(project.id, item);
    schema = instantiateBlock({
      block: resolveMaterial(item, 'reference'),
      schema,
      parentId: schema.layout.root,
      parameters: {},
      createId: next,
      createElementId: next,
    }).schema;
  }
  const api = process.argv.includes('--patients')
    ? await service.updateProjectApi(project.id, patientApi(project.id))
    : await service.getProjectApi(project.id);
  const installed = api.revision ? await patientInstallation(api) : undefined;
  if (installed)
    await service.withApiInstallation(project.id, true, async (file) =>
      file.save(JSON.stringify({ snapshot: installed, history: [] }), () => {}),
    );
  const references = new Map([[page.id, ref]]);
  if (api.revision) {
    const login = await service.createPage(project.id, { name: 'Login', slug: 'login' });
    const loginRef = {
      ...ref,
      pageId: login.id,
      slug: login.slug,
      relativePath: login.relativePath,
    };
    references.set(login.id, loginRef);
    const application = defaultApplicationConfig();
    Object.assign(application.auth, { enabled: true, loginApiId: 'login', userApiId: 'me' });
    const { shell } = await service.getSettings(project.id);
    await service.updateSettings({
      projectId: project.id,
      application,
      shell: { ...shell, loginPageId: login.id, homePageId: page.id },
    });
    const loginPage = await getWorkingSchemaState(loginRef);
    const signIn = loginPage.schema;
    signIn.elements.form_login = { type: 'form', props: {} };
    signIn.layout.structure.form_login = ['input_user'];
    signIn.elements.input_user = { type: 'input', props: { fieldName: 'user' } };
    signIn.elements.button_login = { type: 'button', props: { text: '登录' } };
    signIn.layout.structure[signIn.layout.root]!.push('form_login', 'button_login');
    signIn.flows.login = {
      startId: 'start',
      nodes: {
        start: { id: 'start', type: 'start', props: {}, prev: [], next: ['request'] },
        request: {
          id: 'request',
          type: 'interfaceRequest',
          props: {
            apiId: 'login',
            bodyFields: { user: { type: 'contextValue', value: 'state.input_user.value' } },
          },
          prev: ['start'],
          next: [],
        },
      },
    };
    signIn.bindElements.push({ id: 'button_login', event: 'onClick', flowId: 'login' });
    const signed = await retainWorkingFixture(loginRef, {
      schema: signIn,
      baseWorkingVersion: loginPage.workingVersion,
    });
    await saveWorkingRevision(loginRef, signed.workingVersion);
    bindPatientActions(schema);
    if (widget.contract?.formField) {
      const selector = Object.keys(schema.elements).find(
        (id) => schema.elements[id]?.type === codeType(widget),
      )!;
      const root = schema.layout.structure[schema.layout.root]!;
      root.splice(root.indexOf(selector), 1);
      schema.layout.structure.form_patient!.push(selector);
      schema.elements[selector]!.props.fieldName = 'patientId';
      schema.bindElements.push({ id: selector, event: 'onQuery', flowId: 'query' });
    }
  }
  const draft = await retainWorkingFixture(ref, {
    baseWorkingVersion: initial.workingVersion,
    schema,
  });
  const manifest = await new ProjectManifestStore().readManifest(project.path);
  await measureProject(initial.schema, manifest, widget);
  const capture = () =>
    captureProjectExport(manifest, (id) => getWorkingSchemaState(references.get(id)!), installed);
  await assert.rejects(capture(), /先保存/);
  if (api.revision) {
    const review = await service.reviewProjectApi(project.id, {
      ...api,
      operations: api.operations.filter((o) => o.apiId !== 'list'),
    });
    assert.ok(review.impacts.some((i) => i.blocked && i.location.includes('query')));
  }
  await saveWorkingRevision(ref, draft.workingVersion);
  const saved = await getWorkingSchemaState(ref);
  const canvas = structuredClone(initial.schema);
  const properties = { ...patientDetail, width: 180, height: 80 };
  const checkCanvas = (props: unknown) => {
    canvas.extensions.flowGraph = {
      'root::init': { nodes: [{ type: 'interfaceRequest', properties: props }] },
    };
    checkPageAssets(manifest, undefined, canvas, page.slug, new Map());
  };
  checkCanvas(properties);
  assert.throws(() => checkCanvas({ ...properties, apiContract: { mockJson: '[]' } }), /流程画布/);
  assert.throws(() => checkCanvas({ ...properties, scenarioId: 'preview' }), /流程画布/);
  const restored = await restoreRevisionToWorking(ref, initial.revisionId, saved.workingVersion);
  assert.deepEqual(restored.schema, initial.schema);
  await restoreRevisionToWorking(ref, saved.revisionId, restored.workingVersion);
  if (api.revision) {
    const working = await getWorkingSchemaState(ref);
    await createProjectApplyService(new ProjectRepository(source)).apply(project.id, page.id, {
      expectedRevisionId: working.revisionId,
      expectedWorkingVersion: working.workingVersion,
      clientRequestId: 'apply_patients',
    });
    assert.deepEqual(await readDesktopSnapshot(project.path, project.id), installed);
  }
  if (api.revision) {
    const broken = {
      ...installed!,
      services: installed!.services.map((service) =>
        service.serviceId === 'clinic' ? { ...service, endpoints: [] } : service,
      ),
    };
    await assert.rejects(
      captureProjectExport(manifest, (id) => getWorkingSchemaState(references.get(id)!), broken),
      /正式环境|应用接口与已安装/,
    );
  }
  const artifact = await prepareWebTemplate();
  const snapshot = buildProjectSnapshot(await capture(), {
    version: artifact.version,
    sha256: artifact.sha256,
  });
  await assert.rejects(buildProjectZip(snapshot, Buffer.from('invalid')), /校验失败/);
  const files = unzipSync(await buildProjectZip(snapshot, artifact.body));
  assert.equal(Object.hasOwn(files, 'origamix.requests.json'), !!installed);
  assert.equal(Object.hasOwn(files, 'origamix.contracts.json'), !!installed);
  if (installed)
    assert.equal(
      Buffer.from(files['origamix.requests.json']!).toString(),
      await readFile(join(project.path, 'origamix.requests.json'), 'utf8'),
    );
  const receipt = JSON.parse(Buffer.from(files['origamix.delivery.json']!).toString());
  assert.deepEqual(receipt.template, snapshot.template);
  assert.equal(receipt.apiRevision, api.revision);
  assert.equal(receipt.pages[0].revisionId, saved.revisionId);
  assert.equal(receipt.materials.length, items.length);
  assert.equal(receipt.dependencies['@origamix/runtime'], artifact.version);
  assert.ok(files['.env.example']);
  for (const [path, bytes] of Object.entries(files)) {
    if (path !== 'origamix.delivery.json')
      assert.equal(receipt.files[path], createHash('sha256').update(bytes).digest('hex'), path);
  }
  const folder = join(tmp, 'export');
  for (const [path, data] of Object.entries(files)) {
    assert.ok(path.split('/').every((p) => p !== '.' && p !== '..' && /^[a-zA-Z0-9_.-]+$/.test(p)));
    const dest = join(folder, path);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, data);
  }
  const desktop = new ProjectService(new ProjectRepository(target), template);
  desktop.registerGrant('copy', folder);
  const opened = await desktop.openProject({ directoryGrantId: 'copy' });
  assert.equal(opened.status, 'opened');
  assert.deepEqual(await desktop.installedMaterials(opened.project.id), items);
  assert.deepEqual(await readDesktopSnapshot(folder, opened.project.id), installed);
  const copy = desktop.listPages(opened.project.id).find((item) => item.id === page.id);
  assert.ok(copy);
  const copyRef = {
    projectPath: folder,
    pageId: copy.id,
    slug: copy.slug,
    relativePath: copy.relativePath,
  };
  const reopened = await getWorkingSchemaState(copyRef);
  assert.deepEqual(reopened.schema, schema);
  assert.equal(reopened.schema.imports?.length, 2);
  const rendered = resolveRuntimePage(reopened.schema, items);
  assert.ok(Object.values(rendered.elements).some((e) => e.type === codeType(widget)));
  assert.ok(!JSON.stringify(rendered).includes('"bundle"'));
  assert.ok(!JSON.stringify(reopened.schema).includes('"bundle"'));
  assert.ok(Object.values(rendered.elements).some((e) => e.type === 'list'));
  // Round-trip a real change. An external edit must block Apply, and user source must survive.
  const home = join(folder, copy.relativePath!);
  const entryPath = join(home, 'index.tsx');
  const handwritten = (await readFile(entryPath, 'utf8')) + '\n// user extension\n';
  await writeFile(entryPath, handwritten);
  const revised = structuredClone(schema);
  revised.elements.delivery_note = { type: 'button', props: { text: 'Delivered' } };
  revised.layout.structure[revised.layout.root]!.push('delivery_note');
  const edit = await retainWorkingFixture(copyRef, {
    schema: revised,
    baseWorkingVersion: reopened.workingVersion,
  });
  await saveWorkingRevision(copyRef, edit.workingVersion);
  const latest = await getWorkingSchemaState(copyRef);
  const apply = () =>
    createProjectApplyService(new ProjectRepository(target)).apply(opened.project.id, copy.id, {
      expectedRevisionId: latest.revisionId,
      expectedWorkingVersion: latest.workingVersion,
      clientRequestId: 'apply_reopened',
    });
  const targetFile = join(home, 'schema.json');
  const baseline = await readFile(targetFile);
  await writeFile(targetFile, JSON.stringify(initial.schema));
  await assert.rejects(apply(), /home\/schema.json/);
  assert.deepEqual(JSON.parse(await readFile(targetFile, 'utf8')), initial.schema);
  await writeFile(targetFile, baseline);
  if (installed) {
    const requests = join(folder, 'origamix.requests.json');
    const original = await readFile(requests);
    await writeFile(requests, '{}');
    await assert.rejects(apply(), /origamix.requests.json/);
    assert.equal(await readFile(requests, 'utf8'), '{}');
    await writeFile(requests, original);
  }
  await apply();
  if (installed) {
    const contracts = join(folder, 'origamix.contracts.json');
    const original = await readFile(contracts);
    await writeFile(contracts, '{}');
    await assert.rejects(apply(), /回执与接口文件不一致/);
    await writeFile(contracts, original);
    await apply();
  }
  assert.deepEqual(JSON.parse(await readFile(targetFile, 'utf8')), revised);
  assert.equal(await readFile(entryPath, 'utf8'), handwritten);
  // Keep TypeScript caches in the temporary project. Resolve only declared dependencies.
  const pkg = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8'));
  const run = (args: string[]) =>
    execFileSync('pnpm', args, {
      cwd: folder,
      stdio: 'inherit',
      env: { ...process.env, VITE_ORIGAMIX_API_ENV: 'default' },
    });
  if (process.argv.includes('--registry')) run(['install', '--ignore-workspace']);
  else {
    const overrides: Record<string, string> = Object.fromEntries(
      Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).map((name) => [
        name,
        'link:' + join(template, 'node_modules', name),
      ]),
    );
    if (process.argv.includes('--packed')) {
      // Keep third-party dependencies offline. Install all Origamix packages from public tarballs.
      for (const name of ['shared', 'runtime', 'materials']) {
        const version = pkg.dependencies['@origamix/' + name];
        const archive = join(
          template,
          '../../release/npm',
          'origamix-' + name + '-' + version + '.tgz',
        );
        overrides['@origamix/' + name] = 'file:' + archive;
        const source = join(template, '..', name);
        const manifest = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'));
        for (const key of Object.keys(manifest.dependencies ?? {}))
          overrides[key] ??= 'link:' + join(source, 'node_modules', key);
      }
    }
    await writeFile(join(folder, 'pnpm-workspace.yaml'), JSON.stringify({ overrides }));
    run(['install', '--offline', '--no-frozen-lockfile']);
  }
  if (api.revision) {
    // Resolve the package installed in the extracted project, not a Server dependency.
    const entry = execFileSync(
      process.execPath,
      ['--input-type=module', '-e', "console.log(import.meta.resolve('@origamix/runtime'))"],
      { cwd: folder, encoding: 'utf8' },
    ).trim();
    const { createOrigamixApp } = await import(entry);
    const delivered = JSON.parse(await readFile(join(folder, 'origamix.project.json'), 'utf8'));
    const app = createOrigamixApp(delivered.application, {
      origin: 'https://delivery.test',
      environmentId: 'default',
      api: JSON.parse(await readFile(join(folder, 'origamix.requests.json'), 'utf8')),
    });
    const endpoints = patientServices();
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.origin, 'https://delivery.test');
      const match = /^\/test\/(clinic|users)(\/.*)$/.exec(url.pathname);
      assert.ok(match);
      url.pathname = match[2]!;
      return (match[1] === 'users' ? endpoints.users : endpoints.clinic)(new Request(url, init));
    };
    try {
      await app.initialize();
      assert.equal((await app.apiRequest('list')).status, 401);
      await app.apiRequest('login', { body: { user: 'alice' } });
      assert.equal(app.auth.isAuthenticated(), true);
      assert.equal((await app.apiRequest('me')).data.user, 'alice');
      assert.deepEqual((await app.apiRequest('list', { query: { page: 2 } })).data.records, [
        { id: 'p2', name: '样例乙' },
      ]);
      const { id } = (await app.apiRequest('create', { body: { name: '样例丙' } })).data;
      await app.apiRequest('edit', { path: { id }, body: { name: '样例丁' } });
      assert.equal((await app.apiRequest('detail', { path: { id } })).data.name, '样例丁');
      await app.apiRequest('remove', { path: { id } });
      assert.equal((await app.apiRequest('detail', { path: { id } })).status, 404);
      console.log('Delivered patient API workflow passed');
    } finally {
      globalThis.fetch = original;
      app.dispose();
    }
  }
  run(['build']);
  if (widget.tsx) {
    const file = join(
      folder,
      'src/components/origamix',
      widget.name + '-' + widget.version.replace('+', '_') + '.tsx',
    );
    const text = await readFile(file, 'utf8');
    const edited = text.replace(/<(select|button) /, '<$1 data-rebuilt="edited-source-verified" ');
    assert.notEqual(text, edited);
    await writeFile(file, edited);
    run(['build']);
    const assets = join(folder, 'dist/assets');
    const { readdir } = await import('node:fs/promises');
    const chunks = await Promise.all(
      (await readdir(assets))
        .filter((n) => n.endsWith('.js'))
        .map((n) => readFile(join(assets, n), 'utf8')),
    );
    assert.ok(chunks.some((c) => c.includes('edited-source-verified')));
    if (process.argv.includes('--render-fixture'))
      execFileSync(
        process.execPath,
        [
          '--import',
          'tsx',
          'test/integration/render-delivery.ts',
          folder,
          ...(api.revision ? ['--patients'] : []),
        ],
        {
          stdio: 'inherit',
          timeout: 20000,
          env: { PATH: process.env.PATH, HOME: process.env.HOME },
        },
      );
    console.log('Edited TSX rebuilt in exported application');
  }
  console.log(
    'Project delivery passed',
    process.argv.includes('--registry')
      ? 'registry'
      : process.argv.includes('--packed')
        ? 'release tarballs'
        : 'workspace dependencies',
  );
} finally {
  source.close();
  target.close();
  await rm(tmp, { recursive: true, force: true });
}
