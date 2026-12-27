import { patientApi } from '../fixtures/patients';
import { measureProject } from './project-baseline';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { unzipSync } from 'fflate';
import { antdBlocks } from '@origamix/materials/antd/manifest';
import {
  isMaterialPackage,
  resolveMaterial,
  schemaMaterial,
  instantiateBlock,
  resolveRuntimePage,
} from '@origamix/shared';
import { prepareWebTemplate } from '../../scripts/template-download';
import { ApplicationDatabase } from '../../src/database/database';
import { ProjectService } from '../../src/projects/desktop/project-service';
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
  const draft = await retainWorkingFixture(ref, {
    baseWorkingVersion: initial.workingVersion,
    schema,
  });
  const manifest = await new ProjectManifestStore().readManifest(project.path);
  await measureProject(initial.schema, manifest, widget);
  const api = process.argv.includes('--patients')
    ? await service.updateProjectApi(project.id, patientApi(project.id))
    : await service.getProjectApi(project.id);
  const capture = () => captureProjectExport(manifest, () => getWorkingSchemaState(ref), api);
  await assert.rejects(capture(), /先保存/);
  await saveWorkingRevision(ref, draft.workingVersion);
  const saved = await getWorkingSchemaState(ref);
  const restored = await restoreRevisionToWorking(ref, initial.revisionId, saved.workingVersion);
  assert.deepEqual(restored.schema, initial.schema);
  await restoreRevisionToWorking(ref, saved.revisionId, restored.workingVersion);
  const artifact = await prepareWebTemplate();
  const snapshot = buildProjectSnapshot(await capture(), {
    version: artifact.version,
    sha256: artifact.sha256,
  });
  await assert.rejects(buildProjectZip(snapshot, Buffer.from('invalid')), /校验失败/);
  const files = unzipSync(await buildProjectZip(snapshot, artifact.body));
  assert.equal(Object.hasOwn(files, 'origamix.api.json'), api.revision > 0);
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
  assert.deepEqual(await desktop.getProjectApi(opened.project.id), api);
  const [copy] = desktop.listPages(opened.project.id);
  assert.ok(copy);
  const reopened = await getWorkingSchemaState({
    projectPath: folder,
    pageId: copy.id,
    slug: copy.slug,
    relativePath: copy.relativePath,
  });
  assert.deepEqual(reopened.schema, schema);
  assert.equal(reopened.schema.imports?.length, 2);
  const rendered = resolveRuntimePage(reopened.schema, items);
  assert.equal(
    Object.values(rendered.elements).find((e) => e.type === 'umd')?.props.bundle,
    widget.source,
  );
  assert.ok(!JSON.stringify(reopened.schema).includes('"bundle"'));
  assert.ok(Object.values(rendered.elements).some((e) => e.type === 'list'));
  // Keep TypeScript caches in the temporary project. Resolve only declared dependencies.
  const pkg = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8'));
  const run = (args: string[]) => execFileSync('pnpm', args, { cwd: folder, stdio: 'inherit' });
  if (process.argv.includes('--registry')) run(['install', '--ignore-workspace']);
  else {
    const overrides = Object.fromEntries(
      Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).map((name) => [
        name,
        'link:' + join(template, 'node_modules', name),
      ]),
    );
    await writeFile(join(folder, 'pnpm-workspace.yaml'), JSON.stringify({ overrides }));
    run(['install', '--offline', '--no-frozen-lockfile']);
  }
  run(['build']);
  console.log(
    'Project delivery passed',
    process.argv.includes('--registry') ? 'registry' : 'workspace dependencies',
  );
} finally {
  source.close();
  target.close();
  await rm(tmp, { recursive: true, force: true });
}
