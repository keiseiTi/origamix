import { createApiCatalog } from '../shared/api-catalog';
import { reviewApi } from '../shared/api-review';
import { loadApi } from './load-project-api';
import { applyApi, saveApi } from './api-document';
import {
  checkApplicationApis,
  resolveProjectAssets,
  type AssetRequest,
} from '../shared/project-assets';
import type { ProjectApiDocument, ProjectManifest } from '@origamix/shared';
import { installMaterial } from '../../materials/install';
import { checkVariableChanges, pagesWithout } from '../shared/page-references';
import { duplicatePageName, duplicatePageSlug } from '../shared/page-duplication';
import {
  requirePageName,
  requireProjectName,
  normalizePageDirectory,
} from '../shared/project-validation';

import {
  prepareSettingsUpdate,
  manifestHash,
  projectNavigation,
  projectSettings,
} from '../shared/project-settings';
import { Check } from '@sinclair/typebox/value';
import { withExclusiveProjectActivity, withProjectActivity } from '../project-activity';
import { ensurePageDirectory, resolvePageDirectory } from './page-directory';
import { type PageDeletion, readPageDeletion, writePageDeletion } from './page-deletion-store';
import {
  createInitialPageSchema,
  validatePageInput,
  assertPageAvailable,
} from '../shared/page-creation';
import { KeyedQueue } from '../../infrastructure/keyed-queue';
import { access, lstat, mkdir, rename, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { nanoid } from 'nanoid';
import {
  ProjectSettingsUpdateSchema,
  TEMPLATE_PROJECT_ID,
  resolveProjectStack,
  type OpenProjectResult,
  type OrigamixPageSchema,
  type PageRecord,
  type ProjectNavigationInfo,
  type ProjectRecord,
  type ProjectSettings,
  type ProjectSettingsUpdate,
} from '@origamix/shared';

import {
  discardInitializedPageSchema,
  getWorkingSchemaState,
  initializePageSchema,
  requireFileSchemaPage,
} from '../../schema/schema-service';
import type { ProjectRepository } from './project-repository';
import type { DiagnosticLogger } from '../../logging/logger';
import { ApiError, conflict, invalid, notFound, ProjectManifestMissingError } from '../../errors';
import { ProjectManifestStore } from './project-manifest-store';
import { DirectoryGrants } from './directory-grants';
import { ProjectScaffoldService } from './project-scaffold';
import { withMaterialFiles, ProjectSourceService } from './project-source';
import { ProjectApplyService } from '../../schema/project-apply-service';

const now = (): string => new Date().toISOString();
const projectQueue = new KeyedQueue();
const withProjectQueue = <T>(projectId: string, action: () => Promise<T>): Promise<T> =>
  projectQueue.run(projectId, action);
export const createProjectApplyService = (projects: ProjectRepository) =>
  new ProjectApplyService(projects, undefined, { publishApi: applyApi });
export class ProjectService {
  private readonly grants = new DirectoryGrants();
  private readonly manifest = new ProjectManifestStore();
  private readonly scaffold: ProjectScaffoldService;
  private readonly source: ProjectSourceService;
  constructor(
    private readonly projects: ProjectRepository,
    templatePath: string,
    private readonly projectApply = createProjectApplyService(projects),
    private readonly clearDiagnostics?: (projectId: string, pageId?: string) => void,
    private readonly logger?: DiagnosticLogger,
  ) {
    this.scaffold = new ProjectScaffoldService();
    this.source = new ProjectSourceService(templatePath);
  }

  registerGrant(id: string, path: string): void {
    this.grants.registerGrant(id, path);
  }

  async createProject(input: {
    layoutEnabled?: boolean;
    name: string;
    code: string;
    pageDirectory?: string;
    directoryGrantId: string;
  }): Promise<ProjectRecord> {
    const name = requireProjectName(input.name.trim());
    const code = input.code.trim();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code)) {
      throw invalid('项目标识仅支持小写字母、数字和连字符');
    }
    const parentPath = this.grants.consumeGrant(input.directoryGrantId);
    const pageDirectory = normalizePageDirectory(input.pageDirectory);
    const path = join(parentPath, code);
    try {
      await access(path);
      throw conflict('目标目录已经存在');
    } catch (error) {
      if (error instanceof Error && error.message === '目标目录已经存在') throw error;
    }
    const temporaryPath = join(parentPath, `.${code}.${nanoid()}.tmp`);
    const id = `project_${nanoid()}`;
    try {
      await this.source.prepareNewProject(temporaryPath, { name, code });
      await this.manifest.replaceTemplateManifest(temporaryPath, {
        projectId: id,
        runtime: 'origamix',
        layout: {
          enabled: input.layoutEnabled ?? false,
          initialVariant: 'side',
        },
        name,
        code,
        pageDirectory,
      });

      await rename(temporaryPath, path);
    } catch (error) {
      await rm(temporaryPath, { recursive: true, force: true });
      throw error;
    }
    return this.reconcile(path);
  }

  async openProject(input: {
    name?: string;
    code?: string;
    directoryGrantId: string;
    pageDirectory?: string;
    initializeIfNeeded?: boolean;
  }): Promise<OpenProjectResult> {
    const path = this.grants.resolveGrant(input.directoryGrantId);
    try {
      await access(join(path, 'origamix.project.json'));
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
      if (this.projects.listProjects().some((project) => project.path === path))
        throw invalid('项目配置文件缺失，请恢复 origamix.project.json 后重新打开');
      try {
        await access(join(path, '.origamix'));
        throw invalid('项目配置文件缺失，请恢复 origamix.project.json 后重新打开');
      } catch (retainedError) {
        if (!(
          retainedError instanceof Error &&
          'code' in retainedError &&
          retainedError.code === 'ENOENT'
        ))
          throw retainedError;
      }
      if (!input.initializeIfNeeded)
        return {
          status: 'initialization_required',
          displayPath: path,
        };
      const directoryName = basename(path);
      const name = requireProjectName((input.name ?? directoryName).trim());
      const inferredCode =
        directoryName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'imported-project';
      const code = (input.code ?? inferredCode).trim();
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code))
        throw invalid('项目标识仅支持小写字母、数字和连字符');
      const pageDirectory = normalizePageDirectory(input.pageDirectory);
      await this.scaffold.initializeExistingProject(path, { name, code, pageDirectory });
    }
    this.grants.consumeGrant(input.directoryGrantId);
    return { status: 'opened', project: await this.reconcile(path) };
  }

  async getStack(projectId: string) {
    const project = this.projects.getProject(projectId);
    if (!project || project.status !== 0) throw notFound('项目不存在或不可用');
    const manifest = await this.manifest.readManifest(project.path);
    if (manifest.projectId !== projectId) throw invalid('项目清单身份已变化，请重新打开项目');
    return resolveProjectStack(await this.manifest.requireEditable(project.path));
  }

  private withAssets<T>(
    projectId: string,
    write: boolean,
    action: (path: string, manifest: ProjectManifest, verify: () => Promise<void>) => Promise<T>,
  ) {
    return withProjectQueue(projectId, async () => {
      const project = this.projects.getProject(projectId);
      if (!project || project.status !== 0) throw notFound('项目不可用');
      const activity = write ? withExclusiveProjectActivity : withProjectActivity;
      return activity(project.path, async () => {
        const check = async () => {
          if (this.projects.getProject(projectId)?.path !== project.path)
            throw conflict('项目路径已变化');
          if (
            (await lstat(project.path)).isSymbolicLink() ||
            !(await lstat(join(project.path, 'origamix.project.json'))).isFile()
          )
            throw invalid('项目目录或清单无效');
          const manifest = await this.manifest.requireEditable(project.path);
          if (
            manifest.projectId !== projectId ||
            projectId === TEMPLATE_PROJECT_ID ||
            (write && manifest.runtime !== 'origamix')
          )
            throw conflict('项目标识或运行环境不符');
          return manifest;
        };
        return action(project.path, await check(), async () => {
          await check();
        });
      });
    });
  }
  applyProjectApi = (projectId: string, revision: number) =>
    this.withAssets(projectId, true, async (path, manifest, verify) => {
      checkApplicationApis(manifest, (await loadApi(path, projectId)).document);
      return applyApi(path, projectId, revision, verify);
    });
  getProjectApi = (projectId: string) =>
    this.withAssets(projectId, false, async (path) => (await loadApi(path, projectId)).document);
  readonly apiCatalog = createApiCatalog(this.getProjectApi);
  private reviewCatalog = (
    manifest: ProjectManifest,
    current: ProjectApiDocument,
    document: ProjectApiDocument,
    save?: { confirmation?: string },
  ) => {
    const { projectId } = manifest;
    const project = this.projects.getProject(projectId);
    if (!project) throw notFound('项目不可用');
    return reviewApi(
      manifest,
      current,
      document,
      this.projects.hasActiveRuns(projectId),
      async ({ pageId, slug }) => {
        await resolvePageDirectory(project.path, manifest.pageDirectory, slug);
        const ref = requireFileSchemaPage(project, this.projects.getPage(projectId, pageId));
        if (ref.relativePath !== join('src', manifest.pageDirectory, slug) || ref.slug !== slug)
          throw conflict('页面路径已变化，请重新打开项目');
        return ref;
      },
      save,
    );
  };
  reviewProjectApi = (projectId: string, document: ProjectApiDocument) =>
    this.withAssets(projectId, true, async (path, manifest) =>
      this.reviewCatalog(manifest, (await loadApi(path, projectId)).document, document),
    );
  updateProjectApi = (projectId: string, document: ProjectApiDocument, confirmation?: string) =>
    this.withAssets(projectId, true, (path, manifest, verify) =>
      saveApi(path, projectId, document, verify, (current) =>
        this.reviewCatalog(manifest, current, document, { confirmation }),
      ),
    );
  resolveAssets = (request: AssetRequest) =>
    this.withAssets(request.projectId, false, async (path, manifest) =>
      resolveProjectAssets(manifest, (await loadApi(path, request.projectId)).document, request),
    );

  installedMaterials = (projectId: string) =>
    this.withAssets(projectId, false, async (_path, manifest) => manifest.installedMaterials ?? []);
  installMaterial = (projectId: string, item: import('@origamix/shared').MaterialPackage) =>
    this.withAssets(projectId, true, async (path, _manifest, verify) => {
      const source = await this.manifest.readSource(path);
      const manifest = await this.manifest.loadSource(path, source);
      if (manifest.projectId !== projectId || this.projects.hasActiveRuns(projectId))
        throw conflict('项目标识已变化或 Agent 正在运行');
      const updated = installMaterial(manifest, item);
      await withMaterialFiles(path, item, async () => {
        await verify();
        await this.manifest.writeManifest(path, updated, source);
      });
    });
  getSettings = (projectId: string): Promise<ProjectSettings> =>
    withProjectQueue(projectId, async () => {
      const project = this.projects.getProject(projectId);
      if (!project || project.status !== 0) throw notFound('项目不存在或不可用');
      return withProjectActivity(project.path, async () => {
        const source = await this.manifest.readSource(project.path);
        const manifest = await this.manifest.loadSource(project.path, source);
        if (manifest.projectId !== projectId || manifest.runtime !== 'origamix')
          throw invalid('项目不支持应用设置');
        return projectSettings(manifest, manifestHash(source));
      });
    });

  updateSettings = (input: ProjectSettingsUpdate): Promise<ProjectSettings> =>
    withProjectQueue(input.projectId, async () => {
      if (!Check(ProjectSettingsUpdateSchema, input)) throw invalid('项目设置无效');
      const project = this.projects.getProject(input.projectId);
      if (!project || project.status !== 0) throw notFound('项目不存在或不可用');
      return withExclusiveProjectActivity(project.path, async () => {
        const source = await this.manifest.readSource(project.path);
        const manifest = await this.manifest.loadSource(project.path, source);
        if (manifest.projectId !== input.projectId || manifest.runtime !== 'origamix')
          throw invalid('项目不支持应用设置');
        if (input.expectedHash && input.expectedHash !== manifestHash(source))
          throw conflict('项目配置已变化，请先核对最新设置');
        const next = await prepareSettingsUpdate(manifest, input, () =>
          this.projects.hasActiveRuns(input.projectId),
        );
        if (next.changed) {
          checkApplicationApis(
            next.manifest,
            (await loadApi(project.path, input.projectId)).document,
          );
          await checkVariableChanges(manifest, next.manifest, async ({ pageId, slug }) => {
            await resolvePageDirectory(project.path, manifest.pageDirectory, slug);
            const ref = requireFileSchemaPage(
              project,
              this.projects.getPage(input.projectId, pageId),
            );
            if (ref.relativePath !== join('src', manifest.pageDirectory, slug) || ref.slug !== slug)
              throw conflict('页面路径已变化，请重新打开项目');
            return ref;
          });
          await this.manifest.writeManifest(project.path, next.manifest, source);
        }
        await this.reconcile(project.path);
        const saved = await this.manifest.readSource(project.path);
        return projectSettings(next.manifest, manifestHash(saved));
      });
    });

  async listProjects() {
    return Promise.all(
      this.projects.listProjects().map(async (project) => {
        try {
          return { ...project, navigation: await this.getNavigation(project.id) };
        } catch (error) {
          // Unavailable projects stay visible so users can reopen or remove them.
          if (!(error instanceof ApiError))
            this.logger?.warn({ event: 'project.navigation.failed', projectId: project.id });
          return { ...project, manifestMissing: error instanceof ProjectManifestMissingError };
        }
      }),
    );
  }

  listPages(projectId: string) {
    return this.projects.listPages(projectId);
  }

  getNavigation = (projectId: string): Promise<ProjectNavigationInfo> =>
    withProjectQueue(projectId, async () => {
      const project = this.projects.getProject(projectId);
      if (!project || project.status !== 0) throw notFound('项目不存在或不可用');
      return withProjectActivity(project.path, async () => {
        const manifest = await this.manifest.readManifest(project.path);
        if (manifest.projectId !== projectId) throw invalid('项目清单归属无效');
        return projectNavigation(manifest);
      });
    });

  async createPage(
    projectId: string,
    input: { name: string; slug: string },
    stepPageId?: string,
  ): Promise<PageRecord> {
    return withProjectQueue(projectId, () =>
      this.createPageWithSchemaUnlocked(projectId, input, createInitialPageSchema(), stepPageId),
    );
  }

  private async createPageWithSchemaUnlocked(
    projectId: string,
    input: { name: string; slug: string },
    schema: OrigamixPageSchema,
    stepPageId?: string,
  ): Promise<PageRecord> {
    const project = this.projects.getProject(projectId);
    if (!project || project.status !== 0) throw notFound('项目不存在或不可用');
    const name = validatePageInput(input);
    const manifestSource = await this.manifest.readSource(project.path);
    const manifest = await this.manifest.loadSource(project.path, manifestSource);
    if (manifest.projectId !== projectId) throw invalid('项目清单归属无效');
    await this.manifest.requireEditable(project.path);
    const pages = manifest.pages;
    const existing = stepPageId && pages.find((item) => item.pageId === stepPageId);
    if (existing) {
      await this.reconcile(project.path);
      const retained = this.projects.getPage(projectId, existing.pageId);
      if (!retained) throw conflict('原操作创建的页面索引不可用');
      return retained;
    }
    assertPageAvailable(pages, name, input.slug, stepPageId);
    const relativePath = join('src', manifest.pageDirectory, input.slug);
    const pagesPath = await ensurePageDirectory(project.path, manifest.pageDirectory);
    const pagePath = join(pagesPath, input.slug);
    try {
      await mkdir(pagePath);
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'EEXIST')
        throw conflict('页面文件已经存在');
      throw error;
    }
    const id = stepPageId ?? `page_${nanoid()}`;
    const pageRef = { projectPath: project.path, pageId: id, slug: input.slug, relativePath };
    let manifestCommitted = false;
    try {
      await this.projectApply.initializeTarget(pageRef, schema);
      await this.source.createPageEntry(
        project.path,
        manifest.pageDirectory,
        input.slug,
        resolveProjectStack(manifest),
        manifest.runtime,
      );
      await initializePageSchema(pageRef, schema);
      const nextPage = { pageId: id, name, slug: input.slug };
      await this.manifest.addPage(project.path, nextPage, manifestSource);
      manifestCommitted = true;
      await this.reconcile(project.path);
    } catch (error) {
      if (!manifestCommitted) {
        await Promise.allSettled([
          this.source.removePageDirectory(
            project.path,
            manifest.pageDirectory,
            input.slug,
            'rollback_' + nanoid(),
          ),
          discardInitializedPageSchema(pageRef),
        ]);
        throw error;
      }
      throw conflict('页面已创建，但本地索引更新失败，请重新打开项目以重建页面索引');
    }
    const page = this.projects.getPage(projectId, id);
    if (!page) throw new Error('页面索引失败');
    return page;
  }

  async renameProject(projectId: string, nameInput: string): Promise<ProjectRecord> {
    return withProjectQueue(projectId, async () => {
      const project = this.projects.getProject(projectId);
      if (!project) throw notFound('项目不存在');
      const name = requireProjectName(nameInput.trim());
      await this.manifest.renameProject(project.path, name);
      return this.reconcile(project.path);
    });
  }

  async renamePage(projectId: string, pageId: string, nameInput: string): Promise<PageRecord> {
    return withProjectQueue(projectId, async () => {
      const project = this.projects.getProject(projectId);
      const page = this.projects.getPage(projectId, pageId);
      if (!project || !page) throw notFound('页面不存在');
      const name = requirePageName(nameInput);
      await this.manifest.renamePage(project.path, pageId, name);
      await this.reconcile(project.path);
      return this.projects.getPage(projectId, pageId)!;
    });
  }

  async duplicatePage(projectId: string, pageId: string): Promise<PageRecord> {
    return withProjectQueue(projectId, async () => {
      const project = this.projects.getProject(projectId);
      const page = this.projects.getPage(projectId, pageId);
      if (!project || !page) throw notFound('页面不存在');
      const current = await getWorkingSchemaState(requireFileSchemaPage(project, page));
      const slugs = new Set(this.projects.listPages(projectId).map(({ slug }) => slug));
      const directory = join(project.path, page.relativePath, '..');
      const slug = await duplicatePageSlug(page.slug, async (candidate) => {
        if (slugs.has(candidate)) return true;
        try {
          await lstat(join(directory, candidate));
          return true;
        } catch (error) {
          if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
          throw error;
        }
      });
      return this.createPageWithSchemaUnlocked(
        projectId,
        { name: duplicatePageName(page.name), slug },
        current.schema,
      );
    });
  }

  checkPageDeletion = (projectId: string, pageId: string) =>
    this.processPageDeletion(projectId, pageId, 'check');

  async deletePage(projectId: string, pageId: string, expectedHash?: string): Promise<void> {
    return this.processPageDeletion(projectId, pageId, 'delete', expectedHash);
  }

  private async processPageDeletion(
    projectId: string,
    pageId: string,
    mode: 'check' | 'delete',
    expectedHash?: string,
  ): Promise<void> {
    await withProjectQueue(projectId, async () => {
      const project = this.projects.getProject(projectId);
      const page = this.projects.getPage(projectId, pageId);
      if (!project) throw notFound('页面不存在');
      return withExclusiveProjectActivity(project.path, async () => {
        const source = await this.manifest.readSource(project.path);
        const manifest = await this.manifest.loadSource(project.path, source);
        const declared = manifest.pages.find((item) => item.pageId === pageId);
        if (expectedHash && declared && expectedHash !== manifestHash(source))
          throw conflict('项目配置已变化，请重新核对并确认删除');
        if (manifest.projectId !== projectId) throw invalid('项目清单归属不匹配');
        let deletion = await readPageDeletion(project.path, pageId);
        if (deletion && deletion.projectId !== projectId) throw invalid('页面删除记录归属不匹配');
        if (deletion?.state === 'completed') {
          if (mode === 'delete') this.clearDiagnostics?.(projectId, pageId);
          return;
        }
        if (page && this.projects.hasActiveRuns(projectId, pageId))
          throw conflict('页面 Agent 正在运行，请先停止后再删除');
        const resume = !!deletion;
        for (const item of manifest.pages)
          await resolvePageDirectory(project.path, manifest.pageDirectory, item.slug);
        await pagesWithout(
          manifest,
          pageId,
          ({ pageId: id, slug }) => {
            const ref = requireFileSchemaPage(project, this.projects.getPage(projectId, id));
            if (
              ref.relativePath !== join('src', manifest.pageDirectory, ref.slug) ||
              slug !== ref.slug
            )
              throw conflict('页面路径已变化，请重新打开项目');
            return ref;
          },
          resume,
        );
        if (!deletion) {
          if (!page || !declared || declared.slug !== page.slug) throw notFound('页面不存在');
          deletion = {
            version: 1,
            projectId,
            pageId,
            pageDirectory: manifest.pageDirectory,
            slug: page.slug,
            state: 'pending',
          };
        }
        if (
          declared &&
          (declared.slug !== deletion.slug || manifest.pageDirectory !== deletion.pageDirectory)
        )
          throw conflict('待删除页面路径已变化，请恢复原页面清单后重试');
        const deletedSlug = deletion.slug;
        if (
          deletion.state === 'pending' &&
          manifest.pages.some((item) => item.pageId !== pageId && item.slug === deletedSlug) &&
          manifest.pageDirectory === deletion.pageDirectory
        )
          throw conflict('待删除目录已被其他页面使用');
        if (deletion.state === 'pending') {
          await this.source.checkPageDirectory(
            project.path,
            deletion.pageDirectory,
            deletion.slug,
            resolveProjectStack(manifest),
            manifest.runtime,
            resume,
            pageId,
          );
          if (mode === 'check') return;
          deletion = await this.archivePageForDeletion(project.path, deletion);
        }
        if (mode === 'check') return;
        if (declared) await this.manifest.removePage(project.path, pageId);
        this.projects.deletePageRecord(projectId, pageId);
        await writePageDeletion(project.path, { ...deletion, state: 'completed' });
        this.clearDiagnostics?.(projectId, pageId);
      });
    });
  }

  private async archivePageForDeletion(
    projectPath: string,
    deletion: PageDeletion,
  ): Promise<PageDeletion> {
    const { pageId } = deletion;
    await writePageDeletion(projectPath, deletion);
    // Keep the durable intent across every destructive stage. Only an explicit retry resumes it.
    await this.source.removePageDirectory(
      projectPath,
      deletion.pageDirectory,
      deletion.slug,
      pageId,
    );
    await discardInitializedPageSchema({
      projectPath: projectPath,
      pageId,
      slug: deletion.slug,
      relativePath: join('src', deletion.pageDirectory, deletion.slug),
    });
    deletion = { ...deletion, state: 'files_removed' };
    await writePageDeletion(projectPath, deletion);
    return deletion;
  }
  async deleteProject(projectId: string): Promise<void> {
    return withProjectQueue(projectId, async () => {
      const project = this.projects.getProject(projectId);
      if (!project) throw notFound('项目不存在');
      return withExclusiveProjectActivity(project.path, async () => {
        if (this.projects.hasActiveRuns(projectId))
          throw conflict('项目中有 Agent 正在运行，请先停止后再删除');
        if (!this.projects.deleteProjectRecord(projectId)) throw notFound('项目不存在');
        this.clearDiagnostics?.(projectId);
      });
    });
  }

  reconcile = async (path: string): Promise<ProjectRecord> =>
    withProjectActivity(path, async () => {
      const manifest = await this.manifest.readManifest(path);
      if (manifest.projectId === TEMPLATE_PROJECT_ID)
        throw invalid('此目录是基础模板，请先创建项目');
      const timestamp = now();
      const pages: PageRecord[] = [];
      for (const item of manifest.pages) {
        const relativePath = join('src', manifest.pageDirectory, item.slug);
        pages.push({
          id: item.pageId,
          projectId: manifest.projectId,
          name: item.name,
          slug: item.slug,
          relativePath,
          status: 0,
          createdAt: timestamp,
          updatedAt: timestamp,
        });
      }
      const project: ProjectRecord = {
        id: manifest.projectId,
        name: manifest.name,
        path,
        status: 0,
        createdAt: timestamp,
        lastOpenedAt: timestamp,
      };
      this.projects.reconcile(project, pages);
      return project;
    });
}
