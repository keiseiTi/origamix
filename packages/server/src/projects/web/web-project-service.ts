import { createApiCatalog } from '../shared/api-catalog';
import { reviewApi } from '../shared/api-review';
import type { ProjectApiDocument } from '@origamix/shared';
import {
  checkApplicationApis,
  resolveProjectAssets,
  type AssetRequest,
} from '../shared/project-assets';
import { installMaterial, materialLock } from '../../materials/install';
import { currentActor, type ProjectAccessPolicy } from '../../actor';
import { checkVariableChanges, pagesWithout } from '../shared/page-references';
import { duplicatePageName, duplicatePageSlug } from '../shared/page-duplication';
import {
  requirePageName,
  requireProjectName,
  normalizePageDirectory,
} from '../shared/project-validation';

import {
  prepareSettingsUpdate,
  projectNavigation,
  projectSettings,
} from '../shared/project-settings';
import { nanoid } from 'nanoid';
import type { Pool, PoolConnection } from 'mysql2/promise';
import {
  isProjectManifest,
  resolveProjectStack,
  validateResolvedProjectStack,
  type ProjectSettingsUpdate,
  type ProjectManifest,
  type ProjectExportSnapshot,
  type ProjectRecord,
  type PageRecord,
  type OrigamixPageSchema,
} from '@origamix/shared';
import { inWebTransaction, isMysqlDuplicate } from '../../database/mysql-web';
import { ApiError, conflict, invalid, notFound } from '../../errors';
import { hashJson } from '../../infrastructure/json-hash';
import { WebSchemaStore } from '../../schema/web-schema-store';
import type { SchemaPageRef } from '../../schema/schema-contracts';
import {
  discardInitializedPageSchema,
  getWorkingSchemaState,
  readExportPage,
  initializePageSchema,
} from '../../schema/schema-service';
import {
  createInitialPageSchema,
  validatePageInput,
  assertPageAvailable,
} from '../shared/page-creation';
import { buildProjectSnapshot, captureProjectExport } from '../export/project-export-snapshot';
import { createProjectManifest } from '../shared/project-manifest';

import { WebProjectRepository, type ProjectRow, type PageRow } from './web-project-repository';

interface WebProject {
  row: ProjectRow;
  manifest: ProjectManifest;
  pages: PageRow[];
}
export interface CreateDatabaseProject {
  name: string;
  code: string;
  pageDirectory: string;
  layoutEnabled?: boolean;
}
type CreatePage = { name: string; slug: string };

const configuration = ({
  runtime,
  framework,
  materialSet,
  pageDirectory,
  installedMaterials,
  name,
  shell,
  layout,
  routing,
  application,
}: ProjectManifest) => ({
  runtime,
  framework,
  materialSet,
  pageDirectory,
  ...(installedMaterials
    ? { installedMaterials, materialLocks: installedMaterials.map(materialLock) }
    : {}),
  name,
  shell,
  layout,
  routing,
  ...(application ? { application } : {}),
});

const toProject = (row: ProjectRow, manifest: ProjectManifest): Omit<ProjectRecord, 'path'> => ({
  id: row.id,
  name: manifest.name,
  status: 0,
  createdAt: row.created_at,
  lastOpenedAt: row.created_at,
});

const toPage = (row: PageRow, manifest: ProjectManifest): PageRecord => ({
  id: row.id,
  projectId: row.project_id,
  slug: row.slug,
  name: row.name,
  relativePath: `src/${manifest.pageDirectory}/${row.slug}`,
  status: 0,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const buildProject = (row: ProjectRow, pages: PageRow[]): WebProject => {
  const { materialLocks, ...stored } = row.configuration as typeof row.configuration & {
    materialLocks?: unknown;
  };
  const manifest: unknown = {
    ...stored,
    projectId: row.id,
    code: row.code,
    pages: pages.map((page) => ({ pageId: page.id, name: page.name, slug: page.slug })),
  };
  if (!isProjectManifest(manifest)) throw invalid('Web 项目配置无效');
  if (
    hashJson(materialLocks ?? null) !==
    hashJson(manifest.installedMaterials?.map(materialLock) ?? null)
  )
    throw invalid('Web 项目物料摘要不一致');
  return { row, manifest, pages };
};

const findPage = (project: WebProject, pageId: string) => {
  const page = project.pages.find(({ id }) => id === pageId);
  if (!page) throw notFound('页面不存在');
  return page;
};

const pageRef = (
  connection: PoolConnection,
  project: WebProject,
  page: PageRow,
  store = new WebSchemaStore(connection, project.row.id),
): SchemaPageRef => ({
  projectId: project.row.id,
  pageId: page.id,
  persistence: {
    manifest: project.manifest,
    apiDocument: () => new WebProjectRepository(connection).apiDocument(project.row.id),
    store,
  },
});

const writeConfiguration = async (
  repository: WebProjectRepository,
  manifest: ProjectManifest,
): Promise<void> => {
  if (!isProjectManifest(manifest)) throw invalid('项目配置或页面关联无效');
  await repository.writeConfiguration(manifest.projectId, configuration(manifest));
};

export class WebProjectService {
  constructor(
    private readonly pool: Pool,
    private readonly policy?: ProjectAccessPolicy,
  ) {}

  private async allowed(
    connection: PoolConnection,
    row: ProjectRow,
    action: Parameters<ProjectAccessPolicy>[0]['action'],
  ) {
    const actor = currentActor();
    if (actor.workspaceId !== row.workspace_id) return false;
    if (!this.policy) return true;
    return (
      (await this.policy({
        transaction: {
          async readForShare(table, column, keys) {
            const fields = Object.keys(keys);
            if (
              !/^ext_[a-z0-9_]+$/.test(table) ||
              !fields.length ||
              ![column, ...fields].every((name) => /^[a-z][a-z0-9_]*$/.test(name))
            )
              throw new Error('Invalid extension lookup');
            const [rows] = await connection.execute<import('mysql2/promise').RowDataPacket[]>(
              'SELECT ' +
                column +
                ' AS value FROM ' +
                table +
                ' WHERE ' +
                fields.map((name) => name + '=?').join(' AND ') +
                ' LIMIT 1 FOR SHARE',
              Object.values(keys),
            );
            return rows[0]?.value;
          },
        },
        actor,
        action,
        project: { id: row.id, workspaceId: row.workspace_id, createdBy: row.created_by },
      })) === true
    );
  }

  private async requireWrite(connection: PoolConnection, row: ProjectRow) {
    if (!(await this.allowed(connection, row, 'write'))) throw new ApiError('无权修改项目', 403);
  }

  // All schema and lifecycle mutations share the database's project-row lock.
  private withProject<T>(
    projectId: string,
    action: (
      repository: WebProjectRepository,
      project: WebProject,
      connection: PoolConnection,
    ) => T | Promise<T>,
    permission: 'read' | 'write' | 'delete' | 'export' | 'admit' = 'read',
  ): Promise<T> {
    return inWebTransaction(this.pool, async (connection) => {
      const repository = new WebProjectRepository(connection);
      if (permission === 'admit') await repository.lockAgentAdmission();
      const row = await repository.lockProject(projectId);
      if (
        !row ||
        !(await this.allowed(connection, row, permission === 'admit' ? 'write' : permission))
      )
        throw notFound('项目不存在');
      return action(
        repository,
        buildProject(row, await repository.listPages(projectId)),
        connection,
      );
    });
  }

  withAgentPage<T>(
    projectId: string,
    pageId: string,
    action: (sql: PoolConnection, page: SchemaPageRef) => Promise<T>,
  ): Promise<T> {
    return this.withProject(
      projectId,
      (_repository, project, connection) =>
        action(connection, pageRef(connection, project, findPage(project, pageId))),
      'admit',
    );
  }

  withAgentWrite = <T>(projectId: string, action: (connection: PoolConnection) => Promise<T>) =>
    this.withProject(projectId, (_repository, _project, connection) => action(connection), 'write');

  agentProjects = {
    // Activity polling must not wait for a concurrent Working transaction.
    hasPage: (projectId: string, pageId: string) =>
      inWebTransaction(this.pool, async (connection) => {
        const row = await new WebProjectRepository(connection).findPageProject(projectId, pageId);
        return !!row && this.allowed(connection, row, 'read');
      }),
    getProject: async (projectId: string) =>
      await this.readOptionalProject(projectId, ({ row, manifest }) => ({
        ...toProject(row, manifest),
        activityKey: projectId,
      })),
    getPage: async (projectId: string, pageId: string) =>
      await this.readOptionalProject(projectId, (project) => {
        const page = project.pages.find(({ id }) => id === pageId);
        return page ? toPage(page, project.manifest) : undefined;
      }),
  };

  private async readOptionalProject<T>(projectId: string, read: (project: WebProject) => T) {
    try {
      return await this.withProject(projectId, (_repository, project) => read(project));
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 404) return undefined;
      throw error;
    }
  }

  readManifest = (projectId: string) =>
    this.withProject(projectId, (_repository, project) => project.manifest);

  checkExportAccess = (projectId: string) => this.withProject(projectId, () => undefined, 'export');

  exportProject = async (projectId: string, template: ProjectExportSnapshot['template']) => {
    const snapshot = await this.withProject(
      projectId,
      async (repository, project, connection) => {
        const store = new WebSchemaStore(connection, projectId, () =>
          this.requireWrite(connection, project.row),
        );
        const pages = new Map(project.pages.map((page) => [page.id, page]));
        const batchSize = 32;
        return captureProjectExport(
          project.manifest,
          async (pageId, index) => {
            const page = pages.get(pageId);
            if (!page) throw notFound('页面不存在');
            if (index % batchSize === 0)
              await store.preloadExportPages(
                project.manifest.pages.slice(index, index + batchSize).map((item) => item.pageId),
              );
            return readExportPage(pageRef(connection, project, page, store));
          },
          await repository.apiDocument(projectId),
        );
      },
      'export',
    );
    return buildProjectSnapshot(snapshot, template);
  };

  async listProjects() {
    return inWebTransaction(this.pool, async (connection) => {
      const repository = new WebProjectRepository(connection);
      const rows: ProjectRow[] = [];
      for (const row of await repository.listProjects())
        if (await this.allowed(connection, row, 'read')) rows.push(row);
      if (!rows.length) return [];
      const pages = await repository.listPages(rows.map((row) => row.id));
      const byProject = new Map<string, PageRow[]>();
      for (const page of pages) {
        const records = byProject.get(page.project_id) ?? [];
        records.push(page);
        byProject.set(page.project_id, records);
      }
      return rows.map((row) => {
        const project = buildProject(row, byProject.get(row.id) ?? []);
        return {
          ...toProject(row, project.manifest),
          navigation: projectNavigation(project.manifest),
          pages: project.pages.map((page) => toPage(page, project.manifest)),
        };
      });
    });
  }

  listPages = (projectId: string) =>
    this.withProject(projectId, (_repository, project) =>
      project.pages.map((page) => toPage(page, project.manifest)),
    );

  resolveSchemaPage = (projectId: string, pageId: string): SchemaPageRef => ({
    projectId,
    pageId,
    withPersistence: (action) =>
      this.withProject(projectId, (_repository, project, connection) => {
        const store = new WebSchemaStore(connection, projectId, () =>
          this.requireWrite(connection, project.row),
        );
        const ref = pageRef(connection, project, findPage(project, pageId), store);
        return action(ref.persistence!);
      }),
  });

  async createDatabaseProject(input: CreateDatabaseProject): Promise<Omit<ProjectRecord, 'path'>> {
    const name = requireProjectName(input.name.trim());
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input.code) || input.code.length > 128)
      throw invalid('项目标识无效或超过 128 字符');
    const id = `project_${nanoid()}`;
    const manifest = createProjectManifest({
      projectId: id,
      name,
      code: input.code,
      runtime: 'origamix',
      pageDirectory: normalizePageDirectory(input.pageDirectory),
      layout: {
        enabled: input.layoutEnabled ?? false,
        initialVariant: 'side',
      },
    });
    if (!isProjectManifest(manifest)) throw invalid('项目配置无效');
    const created_at = new Date().toISOString();
    const row = {
      id,
      workspace_id: currentActor().workspaceId,
      created_by: currentActor().subject,
      code: input.code,
      configuration: configuration(manifest),
      created_at,
    };
    try {
      await inWebTransaction(this.pool, async (connection) => {
        if (!(await this.allowed(connection, row, 'create')))
          throw new ApiError('无权创建项目', 403);
        await new WebProjectRepository(connection).insertProject(row);
      });
    } catch (error) {
      if (isMysqlDuplicate(error)) throw conflict('项目标识已存在');
      throw error;
    }
    return toProject(row, manifest);
  }

  private insertPage = async (
    repository: WebProjectRepository,
    connection: PoolConnection,
    project: WebProject,
    input: CreatePage,
    schema: OrigamixPageSchema,
    stepPageId?: string,
  ) => {
    const name = validatePageInput(input);
    if (Array.from(name).length > 80 || input.slug.length > 128) throw invalid('页面信息无效');
    const existing = stepPageId && project.pages.find((page) => page.id === stepPageId);
    if (existing) return toPage(existing, project.manifest);
    assertPageAvailable(project.pages, name, input.slug, stepPageId);

    const id = stepPageId ?? `page_${nanoid()}`;
    const now = new Date().toISOString();
    const page = {
      id,
      project_id: project.row.id,
      name,
      slug: input.slug,
      created_at: now,
      updated_at: now,
    };
    const manifest = {
      ...project.manifest,
      pages: [...project.manifest.pages, { pageId: id, name, slug: input.slug }],
    };
    await repository.insertPage(page);
    await initializePageSchema(pageRef(connection, { ...project, manifest }, page), schema);
    return toPage(page, manifest);
  };

  createPage = (projectId: string, input: CreatePage, stepPageId?: string) =>
    this.withProject(
      projectId,
      (repository, project, connection) =>
        this.insertPage(
          repository,
          connection,
          project,
          input,
          createInitialPageSchema(),
          stepPageId,
        ),
      'write',
    );

  duplicatePage = (projectId: string, pageId: string) =>
    this.withProject(
      projectId,
      async (repository, project, connection) => {
        const page = findPage(project, pageId);
        const { schema } = await getWorkingSchemaState(pageRef(connection, project, page));
        const slug = await duplicatePageSlug(
          page.slug.slice(0, 108).replace(/-+$/, ''),
          (candidate) => project.pages.some((item) => item.slug === candidate),
        );
        return this.insertPage(
          repository,
          connection,
          project,
          { name: duplicatePageName(page.name), slug },
          schema,
        );
      },
      'write',
    );

  getStack = (projectId: string) =>
    this.withProject(projectId, (_repository, { manifest }) =>
      validateResolvedProjectStack(resolveProjectStack(manifest)),
    );

  getNavigation = (projectId: string) =>
    this.withProject(projectId, (_repository, { manifest }) => projectNavigation(manifest));

  getProjectApi = (projectId: string) =>
    this.withProject(projectId, (repository) => repository.apiDocument(projectId));
  readonly apiCatalog = createApiCatalog(this.getProjectApi);
  private reviewCatalog = async (
    repository: WebProjectRepository,
    project: WebProject,
    connection: PoolConnection,
    document: ProjectApiDocument,
    save?: { confirmation?: string },
  ) => {
    const { projectId } = project.manifest;
    return reviewApi(
      project.manifest,
      await repository.apiDocument(projectId),
      document,
      ({ pageId }) => pageRef(connection, project, findPage(project, pageId)),
      save,
    );
  };
  reviewProjectApi = (projectId: string, document: ProjectApiDocument) =>
    this.withProject(
      projectId,
      (repository, project, connection) =>
        this.reviewCatalog(repository, project, connection, document),
      'write',
    );
  updateProjectApi = (projectId: string, document: ProjectApiDocument, confirmation?: string) =>
    this.withProject(
      projectId,
      async (repository, project, connection) => {
        await this.reviewCatalog(repository, project, connection, document, { confirmation });
        return repository.updateApiDocument(projectId, document);
      },
      'write',
    );
  resolveAssets = (request: AssetRequest) =>
    this.withProject(request.projectId, async (repository, { manifest }) =>
      resolveProjectAssets(manifest, await repository.apiDocument(request.projectId), request),
    );
  installedMaterials = async (projectId: string) =>
    (await this.readManifest(projectId)).installedMaterials ?? [];
  installMaterial = (projectId: string, item: import('@origamix/shared').MaterialPackage) =>
    this.withProject(
      projectId,
      async (repository, { manifest }) => {
        if (!(await repository.assertNoActiveRuns(projectId))) throw conflict('请先停止项目 Agent');
        await writeConfiguration(repository, installMaterial(manifest, item));
      },
      'write',
    );
  getSettings = (projectId: string) =>
    this.withProject(projectId, (_repository, { manifest }) =>
      projectSettings(manifest, hashJson(manifest)),
    );

  updateSettings = (input: ProjectSettingsUpdate) =>
    this.withProject(
      input.projectId,
      async (repository, project, connection) => {
        const { manifest } = project;
        if (input.expectedHash && input.expectedHash !== hashJson(manifest))
          throw conflict('项目配置已变化，请先核对最新设置');
        const next = await prepareSettingsUpdate(
          manifest,
          input,
          async () => !(await repository.assertNoActiveRuns(input.projectId)),
        );
        if (next.changed) {
          checkApplicationApis(next.manifest, await repository.apiDocument(input.projectId));
          await checkVariableChanges(manifest, next.manifest, ({ pageId }) =>
            pageRef(connection, project, findPage(project, pageId)),
          );
          await writeConfiguration(repository, next.manifest);
        }
        return projectSettings(next.manifest, hashJson(next.manifest));
      },
      'write',
    );

  renameProject = (projectId: string, input: string) =>
    this.withProject(
      projectId,
      async (repository, { row, manifest }) => {
        const name = requireProjectName(input.trim());
        const next = { ...manifest, name };
        await writeConfiguration(repository, next);
        return toProject(row, next);
      },
      'write',
    );

  renamePage = (projectId: string, pageId: string, input: string) =>
    this.withProject(
      projectId,
      async (repository, project) => {
        const name = requirePageName(input);
        return toPage(
          await repository.updatePageName(findPage(project, pageId), name),
          project.manifest,
        );
      },
      'write',
    );

  checkPageDeletion = (projectId: string, pageId: string) =>
    this.processPageDeletion(projectId, pageId, 'check');

  deletePage = (projectId: string, pageId: string, expectedHash?: string) =>
    this.processPageDeletion(projectId, pageId, 'delete', expectedHash);

  private processPageDeletion = (
    projectId: string,
    pageId: string,
    mode: 'check' | 'delete',
    expectedHash?: string,
  ) =>
    this.withProject(
      projectId,
      async (repository, project, connection) => {
        if (expectedHash && !project.pages.some((page) => page.id === pageId)) return;
        if (expectedHash && expectedHash !== hashJson(project.manifest))
          throw conflict('项目配置已变化，请重新核对并确认删除');
        const page = findPage(project, pageId);
        if (!(await repository.assertNoActiveRuns(projectId, pageId)))
          throw conflict('请先停止页面 Agent');
        const { manifest } = project;
        const next = {
          ...manifest,
          pages: await pagesWithout(manifest, pageId, ({ pageId: id }) =>
            pageRef(connection, project, findPage(project, id)),
          ),
        };
        if (mode === 'check') return;
        await writeConfiguration(repository, next);
        await discardInitializedPageSchema(pageRef(connection, project, page));
        await repository.deleteAgentRecords(projectId, pageId);
        await repository.deletePage(projectId, pageId);
      },
      'write',
    );

  deleteProject = (projectId: string) =>
    this.withProject(
      projectId,
      async (repository) => {
        if (!(await repository.assertNoActiveRuns(projectId))) throw conflict('请先停止项目 Agent');
        await repository.deleteAgentRecords(projectId);
        await repository.deleteProject(projectId);
      },
      'delete',
    );
}
