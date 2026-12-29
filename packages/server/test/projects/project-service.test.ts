import { count } from 'drizzle-orm';
import { conversations as threads, messages, agentRuns, agentToolAudits } from '@/database/schema';
import { defaultApplicationConfig, initializationDocument } from '@origamix/shared';
import { retainWorkingFixture } from '../helpers/retain-working-fixture';
import { ProjectManifestStore } from '@/projects/desktop/project-manifest-store';
import { access, cp, mkdtemp, readFile, rm, writeFile, rename, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApplicationDatabase } from '@/database/database';
import { ProjectRepository } from '@/projects/desktop/project-repository';
import { ProjectService } from '@/projects/desktop/project-service';
import { ProjectApplyService } from '@/schema/project-apply-service';
import { ProjectSourceService } from '@/projects/desktop/project-source';
import {
  getWorkingSchemaState,
  saveWorkingRevision,
  requireFileSchemaPage,
} from '@/schema/schema-service';
import { AgentRunRepository } from '@/agent/persistence/run-repository';
import { AgentRunService } from '@/agent/page/run-service';
import { DEFAULT_AGENT_RUN_BUDGET } from '@/agent/model/run-budget';
import { AgentToolAuditRepository } from '@/agent/persistence/tool-audit-repository';
import { ConversationRepository } from '@/conversations/conversation-repository';
import { ConversationService } from '@/conversations/conversation-service';
import { deferred } from '../helpers/deferred';

const directories: string[] = [];
const templatePath = fileURLToPath(new URL('../../../template', import.meta.url));

const deletionFixture = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'origamix-page-deletion-'));
  directories.push(directory);
  const database = new ApplicationDatabase(join(directory, 'application.db'));
  const projects = new ProjectRepository(database);
  const service = new ProjectService(projects, templatePath);
  service.registerGrant('grant_delete', directory);
  const project = await service.createProject({
    name: 'Delete',
    code: 'delete',
    directoryGrantId: 'grant_delete',
  });
  const page = await service.createPage(project.id, { name: 'Home', slug: 'home' });
  return { directory, database, projects, service, project, page };
};

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

it('preserves an external manifest edit made while saving project routing', async () => {
  const { database, project, service } = await deletionFixture();
  try {
    const before = await service.getSettings(project.id);
    const path = join(project.path, 'origamix.project.json');
    const external = JSON.parse(await readFile(path, 'utf8'));
    external.shell.title = 'External title';
    const contents = JSON.stringify(external);
    const write = ProjectManifestStore.prototype.writeManifest;
    vi.spyOn(ProjectManifestStore.prototype, 'writeManifest').mockImplementationOnce(
      async function (this: ProjectManifestStore, projectPath, manifest, expectedSource) {
        await writeFile(path, contents);
        await write.call(this, projectPath, manifest, expectedSource);
      },
    );
    await expect(
      service.updateSettings({
        projectId: project.id,
        shell: before.shell,
        layout: before.layout,
        routing: { mode: 'hash', basePath: '/admin/' },
      }),
    ).rejects.toThrow('项目文件已被修改');
    expect(await readFile(path, 'utf8')).toBe(contents);
    const renamed = await service.updateSettings({
      projectId: project.id,
      name: 'Renamed',
      layout: { enabled: true },
    });
    expect(renamed).toMatchObject({
      name: 'Renamed',
      shell: { title: 'External title' },
      layout: { ...before.layout, enabled: true },
      routing: before.routing,
    });
  } finally {
    database.close();
  }
});

describe('Project page persistence and recovery', () => {
  it('protects navigation targets across drafts, checkpoints and applied files', async () => {
    const { database, project, page, service } = await deletionFixture();
    try {
      const other = await service.createPage(project.id, { name: 'List', slug: 'list' });
      const ref = requireFileSchemaPage(project, other);
      const original = await getWorkingSchemaState(ref);
      const linked = {
        ...original.schema,
        flows: {
          jump: {
            startId: 'start',
            nodes: {
              start: { id: 'start', type: 'start', props: {}, prev: [], next: ['go'] },
              go: {
                id: 'go',
                type: 'navigatePage',
                props: { pageId: page.id },
                prev: ['start'],
                next: [],
              },
            },
          },
        },
      } satisfies typeof original.schema;
      await retainWorkingFixture(ref, { baseWorkingVersion: 1, schema: linked });
      const before = await getWorkingSchemaState(ref);
      await expect(service.deletePage(project.id, page.id)).rejects.toThrow('工作副本');
      expect(await getWorkingSchemaState(ref)).toEqual(before);
      const saved = await saveWorkingRevision(ref, before.workingVersion);
      await retainWorkingFixture(ref, {
        baseWorkingVersion: saved.workingVersion,
        schema: original.schema,
      });
      await expect(service.checkPageDeletion(project.id, page.id)).rejects.toThrow('最新保存版本');
      await saveWorkingRevision(ref, (await getWorkingSchemaState(ref)).workingVersion);
      const target = join(project.path, other.relativePath, 'schema.json');
      await writeFile(target, JSON.stringify(linked));
      await expect(service.deletePage(project.id, page.id)).rejects.toThrow('已应用文件');
      await writeFile(target, JSON.stringify(original.schema));
      const source = join(project.path, page.relativePath, 'custom.ts');
      await writeFile(source, 'custom');
      await expect(service.deletePage(project.id, page.id)).rejects.toThrow('custom.ts');
      expect(await readFile(source, 'utf8')).toBe('custom');
      await rm(source);
      const entry = join(project.path, page.relativePath, 'index.tsx');
      const generated = await readFile(entry, 'utf8');
      await writeFile(entry, generated + '// custom');
      await expect(service.checkPageDeletion(project.id, page.id)).rejects.toThrow('index.tsx');
      await writeFile(entry, generated);
      const external = join(project.path, page.relativePath, 'schema.json');
      const baseline = await readFile(external, 'utf8');
      await writeFile(external, JSON.stringify(linked));
      await expect(service.deletePage(project.id, page.id)).rejects.toThrow('外部修改');
      await writeFile(external, baseline);
      await service.deletePage(project.id, page.id);
      await access(join(project.path, '.origamix', 'page-trash', page.id, 'schema.json'));
    } finally {
      database.close();
    }
  });

  it('checks deletion without archiving files, removing the record or starting a deletion', async () => {
    const { database, projects, project, page, service } = await deletionFixture();
    try {
      const schema = join(project.path, page.relativePath, 'schema.json');
      const before = await readFile(schema, 'utf8');
      await service.checkPageDeletion(project.id, page.id);
      expect(await readFile(schema, 'utf8')).toBe(before);
      expect(projects.getPage(project.id, page.id)?.id).toBe(page.id);
      const intent = join(project.path, '.origamix', 'page-deletions', `${page.id}.json`);
      await expect(access(intent)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      database.close();
    }
  });

  it('deletes page Agent records and source while preserving the project directory', async () => {
    const { database, projects, project, page, service } = await deletionFixture();
    try {
      const runs = new AgentRunRepository(database);
      const conversations = new ConversationService(
        database,
        projects,
        new ConversationRepository(database),
        runs,
      );
      const { run } = conversations.startRun({
        projectId: project.id,
        pageId: page.id,
        clientRequestId: 'request_lifecycle',
        baseWorkingVersion: 1,
        modelRef: 'fake/model',
        runKind: 'page_assistant',
        budget: DEFAULT_AGENT_RUN_BUDGET,
        promptVersion: '1',
        policyVersion: '1',
        toolsetVersion: '1',
        materialManifestVersion: '1',
        content: { version: '1', blocks: [{ type: 'text', text: 'test' }] },
      });
      await new AgentRunService(runs).transition(run.id, 'interrupted');
      new AgentToolAuditRepository(database).append({
        runId: run.id,
        toolName: 'complete_page_run',
        phase: 'started',
        durationMs: 0,
        occurredAt: new Date().toISOString(),
      });
      await service.deletePage(project.id, page.id);
      expect(projects.getPage(project.id, page.id)).toBeUndefined();
      for (const table of [threads, messages, agentRuns, agentToolAudits]) {
        expect(database.orm.select({ count: count() }).from(table).get()).toEqual({ count: 0 });
      }
      await expect(
        access(join(project.path, page.relativePath, 'schema.json')),
      ).rejects.toMatchObject({ code: 'ENOENT' });
      await service.deleteProject(project.id);
      expect(projects.getProject(project.id)).toBeUndefined();
      await access(join(project.path, 'origamix.project.json'));
    } finally {
      database.close();
    }
  });

  it('cleans up the page directory when the project manifest changes during page creation', async () => {
    const { database, project, service, projects } = await deletionFixture();
    try {
      const createEntry = ProjectSourceService.prototype.createPageEntry;
      vi.spyOn(ProjectSourceService.prototype, 'createPageEntry').mockImplementationOnce(
        async function (this: ProjectSourceService, ...args) {
          await createEntry.apply(this, args);
          await new ProjectManifestStore().renameProject(project.path, 'External change');
        },
      );
      await expect(
        service.createPage(project.id, { name: 'Conflict', slug: 'conflict' }),
      ).rejects.toThrow('已变化');
      await expect(access(join(project.path, 'src/pages/conflict'))).rejects.toThrow();
      expect(projects.listPages(project.id)).toHaveLength(1);
    } finally {
      database.close();
    }
  });

  it('waits for an admitted Working write before deletion and rejects new page activity during cleanup', async () => {
    const { database, project, page, service } = await deletionFixture();
    const release = deferred(),
      entered = deferred();
    try {
      const pageRef = {
        projectPath: project.path,
        pageId: page.id,
        slug: page.slug,
        relativePath: page.relativePath,
      };
      const working = await getWorkingSchemaState(pageRef);
      const written = vi.fn();
      const removed = vi.spyOn(ProjectSourceService.prototype, 'removePageDirectory');
      const write = retainWorkingFixture(
        pageRef,
        {
          baseWorkingVersion: working.workingVersion,
          schema: {
            ...working.schema,
            elements: {
              ...working.schema.elements,
              [working.schema.layout.root]: {
                ...working.schema.elements[working.schema.layout.root]!,
                props: { padding: 22 },
              },
            },
          },
        },
        {
          beforeWrite: async () => {
            entered.resolve();
            await release.promise;
          },
          afterWorkingStage: (stage) => {
            if (stage === 'working') written();
          },
        },
      );
      await entered.promise;
      const deletion = service.deletePage(project.id, page.id);
      // The queued project owner marks admission closed before waiting on the retained writer.
      await Promise.resolve();
      await expect(getWorkingSchemaState(pageRef)).rejects.toMatchObject({ statusCode: 409 });
      expect(removed).not.toHaveBeenCalled();
      release.resolve();
      await write;
      await expect(deletion).rejects.toThrow('未保存');
      expect(removed).not.toHaveBeenCalled();
      await saveWorkingRevision(pageRef, working.workingVersion + 1);
      await service.deletePage(project.id, page.id);
      expect(written.mock.invocationCallOrder[0]).toBeLessThan(
        removed.mock.invocationCallOrder[0]!,
      );
    } finally {
      release.resolve();
      database.close();
    }
  });
  // Destructive authorization and interruption are not covered by creation or HTTP success checks.
  it.each(['src', 'parent', 'leaf', 'metadata'] as const)(
    'rejects a symlink at %s before deleting source or retained drafts',
    async (boundary) => {
      const fixture = await deletionFixture();
      const { directory, database, project, page, service } = fixture;
      try {
        const relative = {
          src: 'src',
          parent: 'src/pages',
          leaf: 'src/pages/home',
          metadata: `.origamix/pages/${page.id}`,
        }[boundary];
        const original = join(project.path, relative),
          external = join(directory, 'external');
        await rename(original, external);
        await symlink(external, original, process.platform === 'win32' ? 'junction' : 'dir');
        const manifestPath = join(project.path, 'origamix.project.json');
        const before = await readFile(manifestPath, 'utf8');
        const sentinel = join(
          external,
          {
            src: 'pages/home/schema.json',
            parent: 'home/schema.json',
            leaf: 'schema.json',
            metadata: 'working.json',
          }[boundary],
        );
        const contents = await readFile(sentinel, 'utf8');
        await expect(service.deletePage(project.id, page.id)).rejects.toThrow('符号链接');
        expect(await readFile(sentinel, 'utf8')).toBe(contents);
        expect(await readFile(manifestPath, 'utf8')).toBe(before);
        expect(fixture.projects.getPage(project.id, page.id)).toBeDefined();
        await access(join(project.path, 'src/pages/home/schema.json'));
      } finally {
        database.close();
      }
    },
  );

  it.each(['files', 'database'] as const)(
    'resumes explicit deletion after %s failure and never deletes a replacement page',
    async (stage) => {
      const { database, projects, project, page, service } = await deletionFixture();
      try {
        const deleteRecord = projects.deletePageRecord.bind(projects);
        const failed =
          stage === 'files'
            ? vi
                .spyOn(ProjectSourceService.prototype, 'removePageDirectory')
                .mockRejectedValueOnce(new Error('interrupted deletion'))
            : vi.spyOn(projects, 'deletePageRecord').mockImplementationOnce((...args) => {
                deleteRecord(...args);
                throw new Error('interrupted deletion');
              });
        await expect(service.deletePage(project.id, page.id)).rejects.toThrow(
          'interrupted deletion',
        );
        failed.mockRestore();
        const pageRef = {
          projectPath: project.path,
          pageId: page.id,
          slug: page.slug,
          relativePath: page.relativePath,
        };
        await expect(getWorkingSchemaState(pageRef)).rejects.toThrow('删除流程');
        // Recreate the service/index as reopening the project would; no cleanup is auto-resumed.
        const reopened = new ProjectService(projects, templatePath);
        await reopened.reconcile(project.path);
        let replacement;
        if (stage === 'database')
          replacement = await reopened.createPage(project.id, { name: 'New home', slug: 'home' });
        await reopened.deletePage(project.id, page.id);
        replacement ??= await reopened.createPage(project.id, { name: 'New home', slug: 'home' });
        await reopened.deletePage(project.id, page.id);
        expect(projects.getPage(project.id, replacement.id)).toBeDefined();
        expect(projects.getPage(project.id, page.id)).toBeUndefined();
        await access(join(project.path, replacement.relativePath, 'schema.json'));
        expect(
          JSON.parse(await readFile(join(project.path, 'origamix.project.json'), 'utf8')).pages,
        ).toEqual([expect.objectContaining({ pageId: replacement.id })]);
        expect(
          JSON.parse(
            await readFile(
              join(project.path, '.origamix/page-deletions', `${page.id}.json`),
              'utf8',
            ),
          ).state,
        ).toBe('completed');
      } finally {
        database.close();
      }
    },
  );

  it('serializes page creation and keeps the page index aligned with an empty manifest', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'origamix-page-index-'));
    directories.push(directory);
    const database = new ApplicationDatabase(join(directory, 'origamix.db'));
    const projects = new ProjectRepository(database);
    const service = new ProjectService(projects, templatePath);
    service.registerGrant('grant_project', directory);
    const project = await service.createProject({
      name: '页面索引',
      code: 'page-index',
      directoryGrantId: 'grant_project',
    });

    await Promise.all([
      service.createPage(project.id, { name: '页面 A', slug: 'page-a' }),
      service.createPage(project.id, { name: '页面 B', slug: 'page-b' }),
    ]);
    expect(projects.listPages(project.id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ slug: 'page-a' }),
        expect.objectContaining({ slug: 'page-b' }),
      ]),
    );

    const page = projects.listPages(project.id)[0]!;
    await Promise.all([
      service.renameProject(project.id, '重命名项目'),
      service.renamePage(project.id, page.id, '重命名页面'),
    ]);
    const renamed = JSON.parse(await readFile(join(project.path, 'origamix.project.json'), 'utf8'));
    expect(renamed.name).toBe('重命名项目');
    expect(renamed.pages.find((item: { pageId: string }) => item.pageId === page.id).name).toBe(
      '重命名页面',
    );
    expect(projects.getPage(project.id, page.id)?.name).toBe('重命名页面');

    const manifestPath = join(project.path, 'origamix.project.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown>;
    await writeFile(manifestPath, `${JSON.stringify({ ...manifest, pages: [] }, null, 2)}\n`);
    await service.reconcile(project.path);
    expect(projects.listPages(project.id)).toEqual([]);
    database.close();
  });

  it('removes page files when creation fails before the manifest is committed', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'origamix-page-rollback-'));
    directories.push(directory);
    const database = new ApplicationDatabase(join(directory, 'origamix.db'));
    const projects = new ProjectRepository(database);
    const apply = new ProjectApplyService(projects);
    const service = new ProjectService(projects, templatePath, apply);
    service.registerGrant('grant_project', directory);
    const project = await service.createProject({
      name: '页面回滚',
      code: 'page-rollback',
      directoryGrantId: 'grant_project',
    });
    vi.spyOn(apply, 'initializeTarget').mockRejectedValueOnce(new Error('simulated write failure'));

    await expect(
      service.createPage(project.id, { name: '失败页面', slug: 'failed-page' }),
    ).rejects.toThrow('simulated write failure');
    await expect(access(join(project.path, 'src', 'pages', 'failed-page'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    expect(
      JSON.parse(await readFile(join(project.path, 'origamix.project.json'), 'utf8')).pages,
    ).toEqual([]);
    database.close();
  });

  it('preserves the winning page on a slug conflict and serializes copies of that page', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'origamix-page-same-slug-'));
    directories.push(directory);
    const database = new ApplicationDatabase(join(directory, 'origamix.db'));
    const projects = new ProjectRepository(database);
    const service = new ProjectService(projects, templatePath);
    service.registerGrant('grant_project', directory);
    const project = await service.createProject({
      name: '同名页面',
      code: 'same-slug',
      directoryGrantId: 'grant_project',
    });

    try {
      const [created, duplicate] = await Promise.allSettled([
        service.createPage(project.id, { name: '页'.repeat(80), slug: 'same-page' }),
        service.createPage(project.id, { name: '页面 B', slug: 'same-page' }),
      ]);
      expect(duplicate).toMatchObject({ status: 'rejected', reason: { statusCode: 409 } });
      if (created.status !== 'fulfilled') throw created.reason;
      const source = created.value;
      const [firstCopy, secondCopy] = await Promise.all([
        service.duplicatePage(project.id, source.id),
        service.duplicatePage(project.id, source.id),
      ]);
      expect(firstCopy.name).toBe(`${'页'.repeat(77)} 副本`);
      expect([firstCopy.slug, secondCopy.slug]).toEqual(['same-page-copy', 'same-page-copy-2']);
      const pages = (await new ProjectManifestStore().readManifest(project.path)).pages;
      expect(pages.map(({ pageId, slug }) => ({ id: pageId, slug }))).toEqual(
        [source, firstCopy, secondCopy].map(({ id, slug }) => ({ id, slug })),
      );
      const target = (page: typeof source) =>
        readFile(join(project.path, page.relativePath, 'schema.json'), 'utf8');
      const original = await target(source);
      expect(await Promise.all([target(firstCopy), target(secondCopy)])).toEqual([
        original,
        original,
      ]);
    } finally {
      database.close();
    }
  });

  it('preserves a manifest-committed page and rebuilds its failed local index', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'origamix-page-recovery-'));
    directories.push(directory);
    const database = new ApplicationDatabase(join(directory, 'origamix.db'));
    const projects = new ProjectRepository(database);
    const service = new ProjectService(projects, templatePath);
    service.registerGrant('grant_project', directory);
    vi.spyOn(projects, 'reconcile').mockImplementationOnce(() => {
      throw new Error('simulated project index failure');
    });
    await expect(
      service.createProject({
        name: '项目恢复',
        code: 'recover-project',
        directoryGrantId: 'grant_project',
      }),
    ).rejects.toThrow('项目已创建，但本地索引更新失败');
    service.registerGrant('recover', join(directory, 'recover-project'));
    await expect(service.openProject({ directoryGrantId: 'recover' })).resolves.toMatchObject({
      status: 'opened',
      project: { name: '项目恢复' },
    });
    service.registerGrant('grant_project', directory);
    const project = await service.createProject({
      name: '页面恢复',
      code: 'page-recovery',
      directoryGrantId: 'grant_project',
    });
    const reconcile = vi.spyOn(projects, 'reconcile').mockImplementationOnce(() => {
      throw new Error('simulated index failure');
    });

    await expect(
      service.createPage(project.id, { name: '已落盘页面', slug: 'durable-page' }),
    ).rejects.toThrow('页面已创建，但本地索引更新失败');
    reconcile.mockRestore();
    const manifest = JSON.parse(
      await readFile(join(project.path, 'origamix.project.json'), 'utf8'),
    ) as { pages: Array<{ pageId: string; slug: string }> };
    expect(manifest.pages).toEqual([
      expect.objectContaining({ pageId: expect.any(String), slug: 'durable-page' }),
    ]);
    await access(join(project.path, 'src', 'pages', 'durable-page', 'schema.json'));

    await service.reconcile(project.path);
    expect(projects.listPages(project.id)).toEqual([
      expect.objectContaining({ id: manifest.pages[0]!.pageId, slug: 'durable-page' }),
    ]);
    database.close();
  });
});

it('reconciles the project without opening pages and imports only the page requested later', async () => {
  const { getWorkingSchemaState } = await import('@/schema/schema-service');
  const directory = await mkdtemp(join(tmpdir(), 'origamix-lazy-page-'));
  directories.push(directory);
  const database = new ApplicationDatabase(join(directory, 'application.db'));
  try {
    const projects = new ProjectRepository(database);
    const service = new ProjectService(projects, templatePath);
    service.registerGrant('lazy_grant', directory);
    const project = await service.createProject({
      name: 'Lazy',
      code: 'lazy',
      directoryGrantId: 'lazy_grant',
    });
    const first = await service.createPage(project.id, { name: 'First', slug: 'first' });
    const second = await service.createPage(project.id, { name: 'Second', slug: 'second' });
    await rm(join(project.path, '.origamix'), { recursive: true, force: true });
    const scaffold = join(directory, 'scaffold');
    await cp(templatePath, scaffold, {
      recursive: true,
      filter: (path) => !path.endsWith('node_modules') && !path.endsWith('dist'),
    });
    service.registerGrant('raw-template', scaffold);
    await expect(service.openProject({ directoryGrantId: 'raw-template' })).rejects.toThrow(
      '基础模板',
    );
    const duplicate = join(directory, 'duplicate');
    await cp(project.path, duplicate, { recursive: true });
    service.registerGrant('duplicate', duplicate);
    await expect(service.openProject({ directoryGrantId: 'duplicate' })).rejects.toThrow(
      '另一目录',
    );
    expect(projects.getProject(project.id)?.path).toBe(project.path);
    service.registerGrant('reopen', project.path);
    expect(await service.openProject({ directoryGrantId: 'reopen' })).toMatchObject({
      status: 'opened',
      project: { id: project.id },
    });
    await expect(access(join(project.path, '.origamix/pages'))).rejects.toThrow();
    const opened = await getWorkingSchemaState({
      projectPath: project.path,
      pageId: first.id,
      slug: first.slug,
      relativePath: first.relativePath,
    });
    expect(opened.workingHash).toBe(opened.savedSchemaHash);
    await expect(access(join(project.path, '.origamix/pages', second.id))).rejects.toThrow();
    expect(
      JSON.parse(await readFile(join(project.path, first.relativePath, 'schema.json'), 'utf8'))
        .extensions.origamix.schemaVersion,
    ).toBe(opened.schema.extensions.origamix.schemaVersion);
  } finally {
    database.close();
  }
});

it('initializes a project manifest when opening an uninitialized directory', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'origamix-imported-project-'));
  directories.push(directory);
  const database = new ApplicationDatabase(join(directory, 'origamix.db'));
  const projects = new ProjectRepository(database);
  const service = new ProjectService(projects, templatePath);
  service.registerGrant('grant_existing', directory);

  const pending = await service.openProject({
    directoryGrantId: 'grant_existing',
    name: '导入项目',
    code: 'imported-project',
  });
  expect(pending.status).toBe('initialization_required');
  if (pending.status !== 'initialization_required') throw new Error('expected inspection');
  await expect(readFile(join(directory, 'origamix.project.json'), 'utf8')).rejects.toMatchObject({
    code: 'ENOENT',
  });
  const initialization = () =>
    service.openProject({
      directoryGrantId: 'grant_existing',
      name: '导入项目',
      code: 'imported-project',
      initializeIfNeeded: true,
    });
  const attempts = await Promise.allSettled([initialization(), initialization()]);
  expect(attempts.filter((item) => item.status === 'fulfilled')).toHaveLength(1);
  expect(attempts.filter((item) => item.status === 'rejected')).toHaveLength(1);
  const accepted = attempts.find((item) => item.status === 'fulfilled');
  if (!accepted || accepted.status !== 'fulfilled') throw new Error('expected initialized project');
  const opened = accepted.value;
  if (opened.status !== 'opened') throw new Error('expected opened project');
  const project = opened.project;
  const manifest = JSON.parse(await readFile(join(directory, 'origamix.project.json'), 'utf8')) as {
    name: string;
    code: string;
  };

  expect(manifest).toMatchObject({
    name: '导入项目',
    code: 'imported-project',
    pageDirectory: 'pages',
  });
  expect(project.name).toBe('导入项目');
  expect(manifest).toMatchObject({
    framework: 'react',
    materialSet: { id: 'official-antd', version: '1.0.0' },
    pages: [],
  });
  expect(manifest).toMatchObject({ runtime: 'external', layout: { enabled: false } });
  await expect(access(join(directory, 'src', 'router.ts'))).rejects.toMatchObject({
    code: 'ENOENT',
  });
  await expect(access(join(directory, 'vite.config.ts'))).rejects.toMatchObject({ code: 'ENOENT' });
  await expect(service.getSettings(project.id)).rejects.toThrow('不支持');
  await expect(service.getSettings(project.id)).rejects.toThrow('不支持应用设置');
  database.close();
});

// New project initialization and runtime-config concurrency cannot be proved by page edit tests.
// Settings references guard page deletion; a completed write is recoverable after a lost response.
it('saves project settings without layout drafts and preserves configuration on conflict or interruption', async () => {
  const { database, service, project, page, projects } = await deletionFixture();
  try {
    const before = await service.getSettings(project.id);
    expect(before.layout.initialVariant).toBe('side');
    const update = {
      name: 'Updated project',
      projectId: project.id,
      layout: { enabled: true, initialVariant: 'mix' as const },
      routing: { mode: 'hash' as const, basePath: '/admin/' },
      shell: {
        ...before.shell,
        homePageId: page.id,
        notFoundPageId: page.id,
        loginPageId: page.id,
        navigation: [
          { id: 'group', title: '管理', hidden: false, icon: 'SettingOutlined' as const },
          {
            id: 'home',
            parentId: 'group',
            title: '',
            pageId: page.id,
            hidden: false,
            icon: 'HomeOutlined' as const,
          },
        ],
      },
    };
    const original = ProjectManifestStore.prototype.writeManifest;
    const injected = vi
      .spyOn(ProjectManifestStore.prototype, 'writeManifest')
      .mockImplementationOnce(async function (this: ProjectManifestStore, ...args) {
        await original.apply(this, args);
        throw new Error('interrupted settings write');
      });
    await expect(service.updateSettings(update)).rejects.toThrow('interrupted');
    injected.mockRestore();
    const reopened = new ProjectService(projects, templatePath);
    const saved = await reopened.updateSettings(update);
    expect(saved.shell).toEqual(update.shell);
    expect((await reopened.getNavigation(project.id)).loginPageId).toBe(page.id);
    expect(saved.name).toBe(update.name);
    expect(projects.listProjects().find((item) => item.id === project.id)?.name).toBe(update.name);
    await expect(access(join(project.path, '.origamix/layout/working.json'))).rejects.toThrow();
    await expect(access(join(project.path, 'src/origamix-layout/schema.json'))).rejects.toThrow();
    const later = await reopened.updateSettings({
      ...update,
      shell: { ...update.shell, title: 'Latest title' },
    });
    expect(later.shell.title).toBe('Latest title');
    await expect(
      reopened.updateSettings({
        ...update,
        shell: { ...update.shell, loginPageId: 'page_missing' },
      }),
    ).rejects.toThrow('页面不存在');
    await expect(
      reopened.updateSettings({
        ...update,
        shell: {
          ...update.shell,
          navigation: [{ id: 'cycle', parentId: 'cycle', title: 'cycle', hidden: false }],
        },
      }),
    ).rejects.toThrow('循环');
    await expect(
      reopened.updateSettings({ ...update, projectId: 'project_foreign' }),
    ).rejects.toThrow();
    await reopened.updateSettings({
      ...update,
      shell: { ...before.shell, loginPageId: page.id },
    });
    await expect(reopened.deletePage(project.id, page.id)).rejects.toThrow('项目设置引用');
    await reopened.updateSettings(update);
    await reopened.renamePage(project.id, page.id, 'Renamed');
    const renamed = await reopened.getSettings(project.id);
    expect(renamed.shell.navigation?.[1]?.pageId).toBe(page.id);
    const disabled = await reopened.updateSettings({
      ...update,
      layout: { ...update.layout, enabled: false },
    });
    expect(disabled.shell).toEqual(update.shell);
    await reopened.updateSettings({
      ...update,
      shell: { title: '', logo: '', navigation: [], standalonePageIds: [] },
    });
    await reopened.deletePage(project.id, page.id);
  } finally {
    database.close();
  }
});

it('persists application declarations and rejects stale settings and removing a live variable', async () => {
  const { project, page, service, database } = await deletionFixture();
  try {
    const application = defaultApplicationConfig();
    application.variables.push({ name: 'user', type: 'object', defaultValue: 'null' });
    const projectId = project.id;
    const before = await service.getSettings(projectId);
    await service.updateSettings({ projectId, application, expectedHash: before.manifestHash });
    expect((await service.getSettings(projectId)).application).toEqual(application);
    await expect(
      service.updateSettings({
        projectId,
        application: defaultApplicationConfig(),
        expectedHash: before.manifestHash,
      }),
    ).rejects.toThrow('已变化');
    const ref = requireFileSchemaPage(project, page);
    const current = await getWorkingSchemaState(ref);
    const fixture = (name: string) =>
      retainWorkingFixture(ref, {
        baseWorkingVersion: current.workingVersion,
        schema: {
          ...current.schema,
          flows: {
            save: {
              startId: 'start',
              nodes: {
                start: { id: 'start', type: 'start', props: {}, prev: [], next: ['write'] },
                write: {
                  id: 'write',
                  type: 'setGlobalVariable',
                  props: {
                    setters: [{ name, scope: 'app', value: { type: 'null', value: null } }],
                  },
                  prev: ['start'],
                  next: [],
                },
              },
            },
          },
        },
      });
    await expect(fixture('missing')).rejects.toThrow('未声明');
    await fixture('user');
    await expect(
      service.updateSettings({ projectId, application: defaultApplicationConfig() }),
    ).rejects.toThrow('仍引用应用变量');
    expect((await service.getSettings(projectId)).application).toEqual(application);
  } finally {
    database.close();
  }
});

it('saves initialization without executing it and protects referenced variables', async () => {
  const { project, service, database } = await deletionFixture();
  try {
    const projectId = project.id;
    const application = defaultApplicationConfig();
    application.variables = [{ name: 'user', type: 'object', defaultValue: 'null' }];
    const flow = initializationDocument().flows.onInit!;
    flow.nodes.start!.next = ['read'];
    flow.nodes.read = {
      id: 'read',
      type: 'customJS',
      prev: ['start'],
      next: [],
      props: {
        value: { type: 'function', value: { params: [], body: "return app.store.get('user');" } },
      },
    };
    application.onInit = { flow, positions: [{ id: 'read', x: 540, y: 160 }] };
    await service.updateSettings({ projectId, application });
    await expect(
      service.updateSettings({ projectId, application: { ...application, variables: [] } }),
    ).rejects.toThrow('初始化仍引用');
    await expect(
      service.updateSettings({
        projectId,
        application: { ...application, auth: { ...application.auth, enabled: true } },
      }),
    ).rejects.toThrow('登录页');
    expect((await service.getSettings(projectId)).application).toEqual(application);
    await service.updateSettings({ projectId, application: defaultApplicationConfig() });
    expect((await service.getSettings(projectId)).application?.onInit).toBeUndefined();
  } finally {
    database.close();
  }
});
