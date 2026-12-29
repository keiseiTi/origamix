import { describe, it, expect } from 'vitest';
import { writeFile, readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';
import { createHash } from 'node:crypto';
import {
  isMaterialPackage,
  instantiateBlock,
  resolveMaterial,
  resolveRuntimePage,
  resolveInstalledMaterials,
  expandMaterialReferences,
  validatePage,
  schemaMaterial,
  type MaterialPackage,
} from '@origamix/shared';
import { antdBlocks } from '@origamix/materials/antd/manifest';
import { ApplicationDatabase } from '@/database/database';
import { localLibrary } from '@/materials/repository';
import { ProjectRepository } from '@/projects/desktop/project-repository';
import { ProjectService } from '@/projects/desktop/project-service';
import { ProjectManifestStore } from '@/projects/desktop/project-manifest-store';
import { createInitialPageSchema } from '@/projects/shared/page-creation';
import { applySchemaOperationBatch } from '@/schema/schema-operation-engine';
import {
  defaultMaterialValidationRuntime,
  validatePageAgainstMaterials,
} from '@/schema/validation/material-validation';
import { getManifestMaterials } from '@/projects/shared/project-materials';
import { buildProjectSnapshot } from '@/projects/export/project-export-snapshot';
import { buildProjectZip } from '@/projects/export/project-export-zip';
const widget: MaterialPackage = {
  name: 'sales-card',
  version: '1.2.3',
  kind: 'umd',
  title: '销售卡',
  description: '销售额',
  source: 'globalThis.OrigamixMaterial={mount(root,props){root.textContent=props.amount}}',
  settings: '{"amount":18}',
  css: 'body{color:blue}',
};
const insert = (block: ReturnType<typeof resolveMaterial>, schema = createInitialPageSchema()) => {
  let counter = 0;
  const next = () => 'item_' + ++counter;
  return instantiateBlock({
    schema,
    block,
    parentId: schema.layout.root,
    createId: next,
    createElementId: next,
    parameters: {},
  });
};
describe('material center', () => {
  it('validates pins, rejects substituted imports and reproduces editor operations', () => {
    expect(isMaterialPackage({ ...widget, version: 'latest' })).toBe(false);
    expect(isMaterialPackage({ ...widget, settings: '1' })).toBe(false);
    const page = createInitialPageSchema();
    const result = insert(resolveMaterial(widget), page);
    expect(() => resolveRuntimePage(result.schema, [])).toThrow('未安装');
    expect(() => resolveRuntimePage(result.schema, [widget, widget])).toThrow('重复');
    expect(
      resolveRuntimePage(result.schema, [widget]).elements[result.rootId]?.props,
    ).not.toHaveProperty('bundle');
    expect(result.schema.elements[result.rootId]?.props).not.toHaveProperty('bundle');
    expect(result.schema.imports).toEqual([{ name: widget.name, version: widget.version }]);
    expect(applySchemaOperationBatch(page, result.operations).schema).toEqual(result.schema);
    expect(validatePage({ ...result.schema, imports: [] }).valid).toBe(false);
    expect(
      applySchemaOperationBatch(result.schema, [
        { operation: 'removeElement', elementId: result.rootId },
      ]).schema.imports,
    ).toBeUndefined();
  });
  it('checks instance settings against the installed property types', () => {
    const typed = {
      ...widget,
      contract: {
        props: { amount: 'number' },
        state: [],
        writable: [],
        actions: [],
        events: [],
        editorConfig: [],
      },
    };
    const { schema, rootId } = insert(resolveMaterial(typed));
    expect(resolveRuntimePage(schema, [typed])).toEqual(schema);
    schema.elements[rootId]!.props.settings = '{"amount":"18"}';
    expect(() => resolveRuntimePage(schema, [typed])).toThrow();
    schema.elements[rootId]!.props.settings = '{"undeclared":true}';
    expect(() => resolveRuntimePage(schema, [typed])).toThrow();
  });
  it('resolves reusable Schema in both modes without mutating the page', () => {
    const block = antdBlocks.find((b) => b.id === 'basic-list')!;
    const [expanded, reference] = resolveInstalledMaterials([schemaMaterial(block, '1.0.0')]);
    const first = insert(expanded!).schema;
    const second = insert(reference!).schema;
    expect(first.imports).toBeUndefined();
    const resolved = expandMaterialReferences(second, [schemaMaterial(block, '1.0.0')]);
    expect(resolved.imports).toBeUndefined();
    expect(second.imports).toHaveLength(1);
    expect(Object.values(resolved.elements).some((e) => e.type === 'list')).toBe(true);
  });
  it('rejects unusable parameters before a material reaches preview', () => {
    const block = antdBlocks.find((b) => b.id === 'basic-list')!;
    const item = schemaMaterial(block, '1.0.0');
    const { schema, rootId } = insert(resolveMaterial(item, 'reference'));
    const materials = { ...defaultMaterialValidationRuntime, installed: [item] };
    const validate = () => validatePageAgainstMaterials(schema, [materials.materialSet], materials);
    expect(validate().errors).toEqual([]);
    schema.elements[rootId]!.props.bundle = JSON.stringify({
      ...block,
      parameters: [
        { name: 'title', label: '标题', paths: [['elements', 'missing', 'props', 'title']] },
      ],
    });
    expect(validate().valid).toBe(false);
    expect(validatePage(schema).valid).toBe(false);
    const malformed = schemaMaterial(
      JSON.parse(String(schema.elements[rootId]!.props.bundle)),
      '1.0.0',
    );
    expect(isMaterialPackage(malformed)).toBe(false);
    delete schema.elements[rootId]!.props.bundle;
    schema.elements[rootId]!.props.parameters = { unknown: 'ignored' };
    expect(validate().valid).toBe(false);
  });
  it('retains project copies after center removal and exports a desktop-readable snapshot', async () => {
    const root = await mkdtemp(join(tmpdir(), 'om-center-'));
    const database = new ApplicationDatabase(':memory:');
    try {
      const library = localLibrary(database);
      await library.publish(widget);
      const catalog = await library.list({ query: '销售', kind: 'umd' });
      expect(catalog.items).toHaveLength(1);
      expect(catalog.items[0]).not.toHaveProperty('source');
      expect((await library.list({ after: 'sales-card@1.2.3' })).items).toHaveLength(0);
      await expect(library.publish(widget)).rejects.toThrow('版本已发布');
      const template = fileURLToPath(new URL('../../../template', import.meta.url));
      const service = new ProjectService(new ProjectRepository(database), template);
      for (const code of ['alpha', 'beta']) {
        const grant = 'grant_' + code;
        service.registerGrant(grant, root);
        const project = await service.createProject({ name: code, code, directoryGrantId: grant });
        await service.installMaterial(project.id, (await library.get('sales-card@1.2.3'))!);
        await expect(service.installMaterial(project.id, widget)).rejects.toThrow('已安装');
        const asset = join(project.path, 'src/components/origamix/sales-card-1.2.3.json');
        expect(JSON.parse(await readFile(asset, 'utf8'))).toEqual(widget);
        const raw = JSON.parse(await readFile(join(project.path, 'origamix.project.json'), 'utf8'));
        expect(raw.materialLocks[0].sha256).toMatch(/^[a-f0-9]{64}$/);
        expect(raw.installedMaterials).toBeUndefined();
        if (code === 'beta') {
          await writeFile(asset, JSON.stringify({ ...widget, source: 'changed' }));
          await expect(service.installedMaterials(project.id)).rejects.toThrow('摘要');
        }
      }
      await library.remove(widget);
      const replacement = { ...widget, title: '替换版本' };
      await library.publish(replacement);
      await expect(library.selected(widget)).rejects.toThrow('内容已变化');
      await expect(library.remove(widget)).rejects.toThrow('内容已变化');
      expect(await library.selected(replacement)).toEqual(replacement);
      await library.remove(replacement);
      expect(await library.list({})).toEqual({ items: [], next: null });
      expect(await library.get('sales-card@1.2.3')).toBeNull();
      const manifest = await new ProjectManifestStore().readManifest(join(root, 'alpha'));
      expect(await service.installedMaterials(manifest.projectId)).toEqual([widget]);
      const materials = getManifestMaterials(manifest);
      const { schema, rootId } = insert(
        materials.blocks.find((m) => m.id === resolveMaterial(widget).id)!,
      );
      const validate = () =>
        validatePageAgainstMaterials(schema, [manifest.materialSet], materials.validation);
      expect(validate().errors).toEqual([]);
      const templateBytes = Buffer.from(
        zipSync({
          'index.html': strToU8('<html></html>'),
          'package.json': strToU8(
            JSON.stringify({
              dependencies: {
                '@origamix/runtime': '1.0.0',
                '@origamix/materials': '1.0.0',
                '@origamix/shared': '1.0.0',
              },
            }),
          ),
        }),
      );
      let eight = schema;
      let counter = 0;
      const next = () => 'copy_' + ++counter;
      for (let i = 1; i < 8; i++) {
        eight = instantiateBlock({
          schema: eight,
          block: resolveMaterial(widget),
          parentId: eight.layout.root,
          parameters: {},
          createId: next,
          createElementId: next,
        }).schema;
      }
      expect(eight.imports).toHaveLength(1);
      const snapshot = buildProjectSnapshot(
        {
          manifest,
          delivery: { pages: [], apiRevision: 0, environments: [], materials: [] },
          pages: [
            { slug: 'home', schema: eight },
            { slug: 'second', schema },
          ],
        },
        { version: '1.0.0', sha256: createHash('sha256').update(templateBytes).digest('hex') },
      );
      expect(
        snapshot.files.filter((f) => f.text.includes(widget.source)).map((f) => f.path),
      ).toEqual(['src/components/origamix/sales-card-1.2.3.json']);
      await expect(
        buildProjectZip(
          { ...snapshot, template: { ...snapshot.template, version: '2.0.0' } },
          templateBytes,
        ),
      ).rejects.toThrow('package.json 缺少固定发布版本：@origamix/runtime');
      await expect(
        buildProjectZip(
          {
            ...snapshot,
            files: [...snapshot.files, { ...snapshot.files[0]!, path: 'INDEX.HTML' }],
          },
          templateBytes,
        ),
      ).rejects.toThrow('导出路径冲突');
      const files = unzipSync(await buildProjectZip(snapshot, templateBytes));
      expect(
        JSON.parse(strFromU8(files['src/components/origamix/sales-card-1.2.3.json']!)),
      ).toEqual(widget);
      expect(JSON.parse(strFromU8(files['origamix.project.json']!)).materialLocks).toHaveLength(1);
      schema.elements[rootId]!.props.settings = '[]';
      expect(validate().valid).toBe(false);
      schema.elements[rootId]!.props.settings = '{}';
      schema.elements[rootId]!.props.bundle = 'other';
      expect(validate().valid).toBe(false);
    } finally {
      database.close();
      await rm(root, { recursive: true, force: true });
    }
  });
});
