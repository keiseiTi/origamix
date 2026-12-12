import { retainWorkingFixture } from '../helpers/retain-working-fixture';
import { hashSchema } from '@/schema/schema-hash';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApplicationDatabase } from '@/database/database';
import { ProjectRepository } from '@/projects/desktop/project-repository';
import { getWorkingSchemaState, saveWorkingRevision } from '@/schema/schema-service';
import { ProjectApplyService } from '@/schema/project-apply-service';
import { TargetSchemaStore } from '@/schema/target-schema-store';
import { ProjectService } from '@/projects/desktop/project-service';

const templatePath = fileURLToPath(new URL('../../../template', import.meta.url));
const directories: string[] = [];

const savePaddingRevision = async (
  page: { projectPath: string; pageId: string; slug: string },
  padding: number,
) => {
  const working = await getWorkingSchemaState(page);
  const root = working.schema.layout.root;
  const draft = await retainWorkingFixture(page, {
    baseWorkingVersion: working.workingVersion,
    schema: {
      ...working.schema,
      elements: {
        ...working.schema.elements,
        [root]: {
          ...working.schema.elements[root]!,
          props: { ...working.schema.elements[root]!.props, padding },
        },
      },
    },
  });
  return saveWorkingRevision(page, draft.workingVersion);
};

afterEach(async () => {
  await Promise.all(directories.splice(0).map((path) => rm(path, { recursive: true })));
});

const setup = async () => {
  const parent = await mkdtemp(join(tmpdir(), 'origamix-apply-'));
  directories.push(parent);
  const database = new ApplicationDatabase(join(parent, 'app.db'));
  const projects = new ProjectRepository(database);
  const projectService = new ProjectService(projects, templatePath);
  projectService.registerGrant('grant', parent);
  const project = await projectService.createProject({
    name: 'Apply test',
    code: 'apply-test',
    directoryGrantId: 'grant',
  });
  const page = await projectService.createPage(project.id, {
    name: 'Customers',
    slug: 'customers',
  });
  return {
    database,
    projects,
    projectService,
    project,
    page,
    apply: new ProjectApplyService(projects),
  };
};

describe('ProjectApplyService', () => {
  it('rejects an external receipt directory before writing the target', async () => {
    const { database, project, page, apply } = await setup();
    try {
      const ref = { projectPath: project.path, pageId: page.id, slug: page.slug };
      await savePaddingRevision(ref, 24);
      const current = await getWorkingSchemaState(ref);
      const target = join(project.path, page.relativePath, 'schema.json');
      const before = await readFile(target, 'utf8');
      const outside = await mkdtemp(join(tmpdir(), 'origamix-receipts-outside-'));
      directories.push(outside);
      await symlink(
        outside,
        join(project.path, '.origamix', 'apply-receipts'),
        process.platform === 'win32' ? 'junction' : 'dir',
      );
      await expect(
        apply.apply(project.id, page.id, {
          expectedRevisionId: current.revisionId,
          expectedWorkingVersion: current.workingVersion,
          clientRequestId: 'review_receipt',
        }),
      ).rejects.toThrow('符号链接');
      expect(await readFile(target, 'utf8')).toBe(before);
      expect(await readdir(outside)).toEqual([]);
      expect(await getWorkingSchemaState(ref)).toEqual(current);
    } finally {
      database.close();
    }
  });

  it('rejects request IDs that could escape the receipt directory', async () => {
    const fixture = await setup();
    const current = await getWorkingSchemaState({
      projectPath: fixture.project.path,
      pageId: fixture.page.id,
      slug: fixture.page.slug,
    });
    const working = await getWorkingSchemaState({
      projectPath: fixture.project.path,
      pageId: fixture.page.id,
      slug: fixture.page.slug,
    });
    await expect(
      fixture.apply.apply(fixture.project.id, fixture.page.id, {
        expectedRevisionId: current.revisionId,
        expectedWorkingVersion: working.workingVersion,
        clientRequestId: '../../../outside',
      }),
    ).rejects.toThrow('应用请求 ID 无效');
    fixture.database.close();
  });

  it('uses the apply target writer when initializing a page target', async () => {
    const fixture = await setup();
    const target = join(fixture.project.path, fixture.page.relativePath, 'schema.json');
    const current = await getWorkingSchemaState({
      projectPath: fixture.project.path,
      pageId: fixture.page.id,
      slug: fixture.page.slug,
    });
    await writeFile(
      target,
      JSON.stringify({ ...current.schema, flows: { stale: { nodes: [], edges: [] } } }),
    );

    await fixture.apply.initializeTarget(
      {
        projectPath: fixture.project.path,
        pageId: fixture.page.id,
        slug: fixture.page.slug,
      },
      current.schema,
    );

    expect(JSON.parse(await readFile(target, 'utf8'))).toEqual(current.schema);
    fixture.database.close();
  });

  it('keeps target schema unchanged until an explicit idempotent apply', async () => {
    const fixture = await setup();
    const target = join(fixture.project.path, fixture.page.relativePath, 'schema.json');
    const before = await readFile(target, 'utf8');
    const changed = await savePaddingRevision(
      { projectPath: fixture.project.path, pageId: fixture.page.id, slug: fixture.page.slug },
      24,
    );
    expect(await readFile(target, 'utf8')).toBe(before);
    expect((await fixture.apply.getState(fixture.project.id, fixture.page.id)).status).toBe(
      'saved_pending_apply',
    );
    const workingState = await getWorkingSchemaState({
      projectPath: fixture.project.path,
      pageId: fixture.page.id,
      slug: fixture.page.slug,
    });
    const input = {
      expectedRevisionId: changed.revisionId,
      expectedWorkingVersion: workingState.workingVersion,
      clientRequestId: 'request_apply',
    };
    const first = await fixture.apply.apply(fixture.project.id, fixture.page.id, input);
    const workingPath = join(
      fixture.project.path,
      '.origamix',
      'pages',
      fixture.page.id,
      'working.json',
    );
    const working = JSON.parse(await readFile(workingPath, 'utf8')) as Record<string, unknown>;
    await writeFile(workingPath, JSON.stringify({ ...working, baselineHash: 'stale-baseline' }));
    const second = await fixture.apply.apply(fixture.project.id, fixture.page.id, input);
    expect(second).toEqual(first);
    expect(JSON.parse(await readFile(target, 'utf8'))).toMatchObject({
      elements: { [workingState.schema.layout.root]: { props: { padding: 24 } } },
    });
    expect((await fixture.apply.getState(fixture.project.id, fixture.page.id)).status).toBe(
      'in_sync',
    );
    fixture.database.close();
  });

  it('preserves a target edit made between Apply validation and replacement', async () => {
    const fixture = await setup();
    try {
      const { project, page } = fixture;
      const saved = await savePaddingRevision(
        { projectPath: project.path, pageId: page.id, slug: page.slug },
        24,
      );
      const schemaPath = join(project.path, page.relativePath, 'schema.json');
      const external = structuredClone(saved.schema);
      external.elements[external.layout.root]!.props.padding = 48;
      const targets = new TargetSchemaStore();
      const write = targets.write.bind(targets);
      vi.spyOn(targets, 'write').mockImplementationOnce(async (ref, schema, beforeRename) => {
        await writeFile(schemaPath, JSON.stringify(external));
        await write(ref, schema, beforeRename);
      });
      const apply = new ProjectApplyService(fixture.projects, targets);
      await expect(
        apply.apply(project.id, page.id, {
          expectedRevisionId: saved.revisionId,
          expectedWorkingVersion: saved.workingVersion,
          clientRequestId: 'request_external_edit_during_apply',
        }),
      ).rejects.toThrow('项目文件已变化');
      expect(JSON.parse(await readFile(schemaPath, 'utf8'))).toEqual(external);
    } finally {
      fixture.database.close();
    }
  });

  it('serializes concurrent requests with the same ID into one stable result', async () => {
    const fixture = await setup();
    const ref = {
      projectPath: fixture.project.path,
      pageId: fixture.page.id,
      slug: fixture.page.slug,
    };
    const changed = await savePaddingRevision(ref, 30);
    const input = {
      expectedRevisionId: changed.revisionId,
      expectedWorkingVersion: (await getWorkingSchemaState(ref)).workingVersion,
      clientRequestId: 'request_concurrent_apply',
    };
    const [first, second] = await Promise.all([
      fixture.apply.apply(fixture.project.id, fixture.page.id, input),
      fixture.apply.apply(fixture.project.id, fixture.page.id, input),
    ]);
    expect(second).toEqual(first);
    fixture.database.close();
  });

  it.each(['target', 'receipt'] as const)(
    'repairs Apply interrupted after writing the %s',
    async (stageToInterrupt) => {
      const fixture = await setup();
      const ref = {
        projectPath: fixture.project.path,
        pageId: fixture.page.id,
        slug: fixture.page.slug,
      };
      const changed = await savePaddingRevision(ref, 44);
      const targets = new TargetSchemaStore();
      const targetWrites = vi.spyOn(targets, 'write');
      const interrupted = new ProjectApplyService(fixture.projects, targets, {
        afterStage: (stage) => {
          if (stage === stageToInterrupt) throw new Error('simulated process interruption');
        },
      });
      const input = {
        expectedRevisionId: changed.revisionId,
        expectedWorkingVersion: (await getWorkingSchemaState(ref)).workingVersion,
        clientRequestId: 'request_interrupted_apply',
      };
      await expect(interrupted.apply(fixture.project.id, fixture.page.id, input)).rejects.toThrow(
        'simulated process interruption',
      );
      const workingPath = join(
        fixture.project.path,
        '.origamix',
        'pages',
        fixture.page.id,
        'working.json',
      );
      expect(JSON.parse(await readFile(workingPath, 'utf8')).baselineHash).not.toBe(
        hashSchema(changed.schema),
      );
      const recovery = new ProjectApplyService(fixture.projects, targets);
      const result = await recovery.apply(fixture.project.id, fixture.page.id, input);
      expect(result).toMatchObject({ revisionId: changed.revisionId, status: 'applied' });
      await expect(recovery.apply(fixture.project.id, fixture.page.id, input)).resolves.toEqual(
        result,
      );
      expect(targetWrites).toHaveBeenCalledOnce();
      expect((await fixture.apply.getState(fixture.project.id, fixture.page.id)).status).toBe(
        'in_sync',
      );
      expect(JSON.parse(await readFile(workingPath, 'utf8')).baselineHash).toBe(
        hashSchema(changed.schema),
      );
      fixture.database.close();
    },
  );

  it('refuses to overwrite an externally changed target when a draft exists', async () => {
    const fixture = await setup();
    const ref = {
      projectPath: fixture.project.path,
      pageId: fixture.page.id,
      slug: fixture.page.slug,
    };
    const current = await getWorkingSchemaState(ref);
    const changed = await savePaddingRevision(ref, 24);
    const target = join(fixture.project.path, fixture.page.relativePath, 'schema.json');
    const external = structuredClone(current.schema);
    external.elements[external.layout.root]!.props = { padding: 12 };
    await writeFile(target, JSON.stringify(external));
    await expect(
      fixture.apply.apply(fixture.project.id, fixture.page.id, {
        expectedRevisionId: changed.revisionId,
        expectedWorkingVersion: (await getWorkingSchemaState(ref)).workingVersion,
        clientRequestId: 'request_conflict',
      }),
    ).rejects.toThrow('项目文件已变化');
    expect(JSON.parse(await readFile(target, 'utf8'))).toMatchObject({
      elements: { [external.layout.root]: { props: { padding: 12 } } },
    });
    fixture.database.close();
  });

  it('reloads a valid external target only after an explicit request', async () => {
    const fixture = await setup();
    const target = join(fixture.project.path, fixture.page.relativePath, 'schema.json');
    const current = await getWorkingSchemaState({
      projectPath: fixture.project.path,
      pageId: fixture.page.id,
      slug: fixture.page.slug,
    });
    const external = structuredClone(current.schema);
    external.elements[external.layout.root]!.props = { padding: 36 };
    await writeFile(target, JSON.stringify(external));

    const scope = {
      projectPath: fixture.project.path,
      pageId: fixture.page.id,
      slug: fixture.page.slug,
    };
    const observed = await fixture.apply.getState(fixture.project.id, fixture.page.id);
    expect(observed.status).toBe('external_change');
    const expected = {
      expectedWorkingVersion: observed.workingVersion,
      expectedTargetHash: observed.targetSchemaHash,
    };
    const reload = (input: typeof expected) =>
      fixture.apply.reloadFromProject(fixture.project.id, fixture.page.id, input);
    const draftSchema = structuredClone(current.schema);
    draftSchema.elements[draftSchema.layout.root]!.props = { padding: 24 };
    const draft = await retainWorkingFixture(scope, {
      baseWorkingVersion: observed.workingVersion,
      schema: draftSchema,
    });
    const retained = await getWorkingSchemaState(scope);
    await expect(reload(expected)).rejects.toThrow('草稿已更新');
    const confirmed = { ...expected, expectedWorkingVersion: draft.workingVersion };
    await writeFile(target, JSON.stringify(current.schema));
    await expect(reload(confirmed)).rejects.toThrow('项目文件已变化');
    expect(await getWorkingSchemaState(scope)).toEqual(retained);
    const revisions = join(fixture.project.path, '.origamix', 'revisions', fixture.page.id);
    expect(await readdir(revisions)).toHaveLength(1);
    await writeFile(target, JSON.stringify(external));
    const reloaded = await reload(confirmed);
    await expect(reload(confirmed)).rejects.toThrow('草稿已更新');
    expect(await readdir(revisions)).toHaveLength(2);
    expect(reloaded.schema).toEqual(external);
    expect(await getWorkingSchemaState(scope)).toMatchObject(reloaded);
    expect((await fixture.apply.getState(fixture.project.id, fixture.page.id)).status).toBe(
      'in_sync',
    );
    fixture.database.close();
  });

  it('reports a moved or missing target schema instead of recreating it', async () => {
    const fixture = await setup();
    const target = join(fixture.project.path, fixture.page.relativePath, 'schema.json');
    await rm(target);
    const current = await getWorkingSchemaState({
      projectPath: fixture.project.path,
      pageId: fixture.page.id,
      slug: fixture.page.slug,
    });
    const working = await getWorkingSchemaState({
      projectPath: fixture.project.path,
      pageId: fixture.page.id,
      slug: fixture.page.slug,
    });

    await expect(
      fixture.apply.apply(fixture.project.id, fixture.page.id, {
        expectedRevisionId: current.revisionId,
        expectedWorkingVersion: working.workingVersion,
        clientRequestId: 'request_missing_target',
      }),
    ).rejects.toThrow('页面目标 Schema 路径已变化或文件不存在');
    await expect(readFile(target, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    fixture.database.close();
  });

  it('requires a dirty Working Schema to be saved before Apply', async () => {
    const fixture = await setup();
    const ref = {
      projectPath: fixture.project.path,
      pageId: fixture.page.id,
      slug: fixture.page.slug,
    };
    const initial = await getWorkingSchemaState(ref);
    const draftSchema = structuredClone(initial.schema);
    draftSchema.elements[draftSchema.layout.root]!.props = { padding: 52 };
    const draft = await retainWorkingFixture(ref, {
      baseWorkingVersion: initial.workingVersion,
      schema: draftSchema,
    });

    expect((await fixture.apply.getState(fixture.project.id, fixture.page.id)).status).toBe(
      'draft_unsaved',
    );
    await expect(
      fixture.apply.apply(fixture.project.id, fixture.page.id, {
        expectedRevisionId: initial.revisionId,
        expectedWorkingVersion: draft.workingVersion,
        clientRequestId: 'request_dirty_draft',
      }),
    ).rejects.toThrow('当前草稿尚未保存版本');

    const saved = await saveWorkingRevision(ref, draft.workingVersion);
    expect((await fixture.apply.getState(fixture.project.id, fixture.page.id)).status).toBe(
      'saved_pending_apply',
    );
    await expect(
      fixture.apply.apply(fixture.project.id, fixture.page.id, {
        expectedRevisionId: saved.revisionId,
        expectedWorkingVersion: saved.workingVersion,
        clientRequestId: 'request_saved_draft',
      }),
    ).resolves.toMatchObject({ revisionId: saved.revisionId, status: 'applied' });
    fixture.database.close();
  });

  it('rejects a page directory symlink that leaves the project', async () => {
    const fixture = await setup();
    const pageDirectory = join(fixture.project.path, fixture.page.relativePath);
    const outside = join(dirname(fixture.project.path), 'outside-page');
    const current = await getWorkingSchemaState({
      projectPath: fixture.project.path,
      pageId: fixture.page.id,
      slug: fixture.page.slug,
    });
    await rm(pageDirectory, { recursive: true });
    await mkdir(outside);
    await writeFile(join(outside, 'schema.json'), JSON.stringify(current.schema));
    await symlink(outside, pageDirectory, process.platform === 'win32' ? 'junction' : 'dir');

    await expect(fixture.apply.getState(fixture.project.id, fixture.page.id)).rejects.toThrow(
      '页面目标路径不属于当前项目',
    );
    fixture.database.close();
  });
});
