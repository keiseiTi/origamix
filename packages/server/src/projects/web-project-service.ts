import { PROJECT_SETTINGS_AGENT_ACTIVE } from '@origamix/shared';
import {
  pagesWithout,
  duplicatePageName,
  prepareProjectSettings,
  projectNavigation,
  projectSettings,
  requireProjectName,
} from './project-settings';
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
import { inWebTransaction, isMysqlDuplicate } from '../database/mysql-web';
import { ApiError, conflict, invalid, notFound } from '../errors';
import { hashJson } from '../infrastructure/json-hash';
import { WebSchemaStore } from '../schema/web-schema-store';
import type { SchemaPageRef } from '../schema/schema-contracts';
import {
  discardInitializedPageSchema,
  getWorkingSchemaState,
  initializePageSchema,
} from '../schema/schema-service';
import { createInitialPageSchema } from './initial-page-schema';
import { normalizePageDirectory } from './page-directory';
import { buildProjectSnapshot, captureProjectExport } from './project-export-snapshot';
import { createProjectManifest } from './project-manifest-store';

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
  name,
  shell,
  layout,
  routing,
}: ProjectManifest) => ({
  runtime,
  framework,
  materialSet,
  pageDirectory,
  name,
  shell,
  layout,
  routing,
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
  const manifest: unknown = {
    ...row.configuration,
    projectId: row.id,
    code: row.code,
    pages: pages.map((page) => ({ pageId: page.id, name: page.name, slug: page.slug })),
  };
  if (!isProjectManifest(manifest)) throw invalid('Web 项目配置无效');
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
): SchemaPageRef => ({
  projectId: project.row.id,
  pageId: page.id,
  persistence: {
    manifest: project.manifest,
    store: new WebSchemaStore(connection, project.row.id),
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
  constructor(private readonly pool: Pool) {}

  // All schema and lifecycle mutations share the database's project-row lock.
  private withProject<T>(
    projectId: string,
    action: (
      repository: WebProjectRepository,
      project: WebProject,
      connection: PoolConnection,
    ) => T | Promise<T>,
    agentAdmission = false,
  ): Promise<T> {
    return inWebTransaction(this.pool, async (connection) => {
      const repository = new WebProjectRepository(connection);
      if (agentAdmission) await repository.lockAgentAdmission();
      const row = await repository.lockProject(projectId);
      if (!row) throw notFound('项目不存在');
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
      true,
    );
  }

  agentProjects = {
    hasPage: (projectId: string, pageId: string) =>
      new WebProjectRepository(this.pool).hasPage(projectId, pageId),
    getProject: async (projectId: string) =>
      await this.readOptionalProject(projectId, ({ row, manifest }) => ({
        ...toProject(row, manifest),
        path: projectId,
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

  exportProject = async (projectId: string, template: ProjectExportSnapshot['template']) => {
    const snapshot = await this.withProject(projectId, (_repository, project, connection) =>
      captureProjectExport(project.manifest, (pageId) =>
        getWorkingSchemaState(pageRef(connection, project, findPage(project, pageId))),
      ),
    );
    return buildProjectSnapshot(snapshot, template);
  };

  async listProjects() {
    return inWebTransaction(this.pool, async (connection) => {
      const repository = new WebProjectRepository(connection);
      const rows = await repository.listProjects();
      const pages = await repository.listPages();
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
        const ref = pageRef(connection, project, findPage(project, pageId));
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
    const row = { id, code: input.code, configuration: configuration(manifest), created_at };
    try {
      await new WebProjectRepository(this.pool).insertProject(row);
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
    const name = input.name.trim();
    if (
      !name ||
      Array.from(name).length > 80 ||
      input.slug.length > 128 ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input.slug)
    )
      throw invalid('页面信息无效');
    const existing = stepPageId && project.pages.find((page) => page.id === stepPageId);
    if (existing) return toPage(existing, project.manifest);
    if (stepPageId && project.pages.some((page) => page.name === name))
      throw conflict('已有同名页面，请指定已有页面或换一个名称');
    if (project.pages.some((page) => page.slug === input.slug)) throw conflict('页面标识已存在');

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
    this.withProject(projectId, (repository, project, connection) =>
      this.insertPage(
        repository,
        connection,
        project,
        input,
        createInitialPageSchema(),
        stepPageId,
      ),
    );

  duplicatePage = (projectId: string, pageId: string) =>
    this.withProject(projectId, async (repository, project, connection) => {
      const page = findPage(project, pageId);
      const { schema } = await getWorkingSchemaState(pageRef(connection, project, page));
      const base = `${page.slug.slice(0, 108).replace(/-+$/, '')}-copy`;
      let slug = base;
      for (let index = 2; project.pages.some((item) => item.slug === slug); index++)
        slug = `${base}-${index}`;
      return this.insertPage(
        repository,
        connection,
        project,
        { name: duplicatePageName(page.name), slug },
        schema,
      );
    });

  getStack = (projectId: string) =>
    this.withProject(projectId, (_repository, { manifest }) =>
      validateResolvedProjectStack(resolveProjectStack(manifest)),
    );

  getNavigation = (projectId: string) =>
    this.withProject(projectId, (_repository, { manifest }) => projectNavigation(manifest));

  getSettings = (projectId: string) =>
    this.withProject(projectId, (_repository, { manifest }) =>
      projectSettings(manifest, hashJson(manifest)),
    );

  updateSettings = (input: ProjectSettingsUpdate) =>
    this.withProject(input.projectId, async (repository, { manifest }) => {
      const next = prepareProjectSettings(manifest, input);
      if (next.changed) {
        if (!(await repository.assertNoActiveRuns(input.projectId)))
          throw new ApiError(
            '请先停止项目 Agent 再保存项目设置',
            409,
            PROJECT_SETTINGS_AGENT_ACTIVE,
          );
        await writeConfiguration(repository, next.manifest);
      }
      return projectSettings(next.manifest, hashJson(next.manifest));
    });

  renameProject = (projectId: string, input: string) =>
    this.withProject(projectId, async (repository, { row, manifest }) => {
      const name = requireProjectName(input.trim());
      const next = { ...manifest, name };
      await writeConfiguration(repository, next);
      return toProject(row, next);
    });

  renamePage = (projectId: string, pageId: string, input: string) =>
    this.withProject(projectId, async (repository, project) => {
      const name = input.trim();
      if (!name) throw invalid('页面名称无效');
      return toPage(
        await repository.updatePageName(findPage(project, pageId), name),
        project.manifest,
      );
    });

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
    this.withProject(projectId, async (repository, project, connection) => {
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
    });

  deleteProject = (projectId: string) =>
    this.withProject(projectId, async (repository) => {
      if (!(await repository.assertNoActiveRuns(projectId))) throw conflict('请先停止项目 Agent');
      await repository.deleteAgentRecords(projectId);
      await repository.deleteProject(projectId);
    });
}
