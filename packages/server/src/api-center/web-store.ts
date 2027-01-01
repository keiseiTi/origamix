import type { ApiSourceObserver } from '../http/extensions';
import { inspectApplication } from './references';
import { pageRef } from '../projects/web/web-project-service';
import { and, eq } from 'drizzle-orm';
import type { Pool, PoolConnection } from 'mysql2/promise';
import { currentActor, type ApiAssetPolicy, type ProjectAccessPolicy } from '../actor';
import { inWebTransaction, webQueries } from '../database/mysql-web';
import { webApiProjects, webApiInstallations } from '../database/mysql-schema';
import { buildProject } from '../projects/web/web-project-mapping';
import { notFound, invalid } from '../errors';
import {
  WebProjectRepository,
  projectPolicyTransaction,
} from '../projects/web/web-project-repository';
import {
  encode,
  readSource,
  readInstallation,
  summary,
  fullAccess,
  type ApiStore,
  type State,
} from './storage';

export const lockSource = async (connection: PoolConnection, workspaceId: string, id: string) => {
  const [row] = await webQueries(connection)
    .select()
    .from(webApiProjects)
    .where(and(eq(webApiProjects.id, id), eq(webApiProjects.workspaceId, workspaceId)))
    .for('update');
  return row && readSource(row.document, row.id, row.workspaceId);
};

// Sharing mutations must take the same source lock without reading the private document.
export const lockApiProject = async (
  connection: PoolConnection,
  workspaceId: string,
  id: string,
) => {
  const source = await lockSource(connection, workspaceId, id);
  return source && { createdBy: source.createdBy };
};

export const saveSource = async (connection: PoolConnection, id: string, document: string) => {
  await webQueries(connection)
    .update(webApiProjects)
    .set({ document })
    .where(eq(webApiProjects.id, id));
};

export const webApiStore = (
  pool: Pool,
  projectPolicy?: ProjectAccessPolicy,
  assetPolicy?: ApiAssetPolicy,
  managed = false,
  observe?: ApiSourceObserver,
): ApiStore => {
  const accessFor = (connection: PoolConnection, id: string, createdBy: string | null) => {
    if (!assetPolicy) return managed ? null : fullAccess;
    const actor = currentActor();
    return assetPolicy({
      actor,
      asset: { id, createdBy, workspaceId: actor.workspaceId },
      transaction: projectPolicyTransaction(connection),
    });
  };
  return {
    list: () =>
      inWebTransaction(pool, async (connection) => {
        const rows = await webQueries(connection)
          .select()
          .from(webApiProjects)
          .where(eq(webApiProjects.workspaceId, currentActor().workspaceId))
          .orderBy(webApiProjects.id);
        const visible = [];
        for (const row of rows) {
          const source = readSource(row.document, row.id, row.workspaceId);
          const access = await accessFor(connection, row.id, source.createdBy);
          if (access) visible.push(summary(source, access));
        }
        return visible;
      }),
    run: (scope, action) =>
      inWebTransaction(pool, async (connection) => {
        const { apiProjectId, projectId } = scope;
        const actor = currentActor();
        const db = webQueries(connection);
        // Always lock application, then source, then authorization rows on this connection.
        const repository = new WebProjectRepository(connection);
        const project = projectId ? await repository.lockProject(projectId) : undefined;
        if (projectId && !project) throw notFound('应用不存在');
        const source = apiProjectId
          ? await lockSource(connection, actor.workspaceId, apiProjectId)
          : undefined;
        if (apiProjectId && !source && scope.action !== 'create') throw notFound('API 项目不存在');
        if (apiProjectId) {
          const access = await accessFor(connection, apiProjectId, source?.createdBy ?? null);
          const { action } = scope;
          if (
            !access ||
            action === 'detach' ||
            (scope.includeScenarios && !access.use) ||
            (action !== 'create' && action !== 'read' && access[action] !== true)
          )
            throw notFound('API 项目不存在');
        }
        let inspect: State['inspect'];
        if (project) {
          const permitted = projectPolicy
            ? await projectPolicy({
                actor,
                action: scope.action === 'read' || scope.action === 'use' ? 'read' : 'write',
                project: {
                  id: project.id,
                  workspaceId: project.workspace_id,
                  createdBy: project.created_by,
                },
                transaction: projectPolicyTransaction(connection),
              })
            : !managed;
          if (permitted !== true) throw notFound('应用不存在');
          const pages = await repository.listPages(project.id);
          const app = buildProject(project, pages);
          const { manifest } = app;
          inspect = () =>
            inspectApplication(manifest, ({ pageId }) => {
              const page = pages.find((p) => p.id === pageId);
              if (!page) throw notFound('页面不存在');
              return pageRef(connection, app, page);
            });
          if (manifest.runtime !== 'origamix') throw invalid('当前应用不支持安装接口');
        }
        const [copy] = projectId
          ? await db
              .select()
              .from(webApiInstallations)
              .where(eq(webApiInstallations.projectId, projectId))
              .for('update')
          : [];
        const installation = copy ? readInstallation(copy.document, copy.projectId) : undefined;
        const update = await action({ source, installation, inspect });
        if (update.source && apiProjectId) {
          const document = encode(update.source);
          if (source) await saveSource(connection, apiProjectId, document);
          else
            await db
              .insert(webApiProjects)
              .values({ id: apiProjectId, workspaceId: actor.workspaceId, document });
        }
        if (update.installation && projectId) {
          const document = encode(update.installation);
          await db
            .insert(webApiInstallations)
            .values({ projectId, document })
            .onDuplicateKeyUpdate({ set: { document } });
        }
        if (apiProjectId && observe) {
          if (update.source) {
            const { project, scenarios } = update.source;
            await observe(db, {
              actor,
              apiProjectId,
              kind: scope.operation ?? (source ? 'scenario' : 'create'),
              snapshot: { project, scenarios },
            });
          } else if (update.installation || scope.action === 'export') {
            await observe(db, { actor, apiProjectId, kind: scope.operation ?? 'export' });
          }
        }
        return update.result;
      }),
  };
};
