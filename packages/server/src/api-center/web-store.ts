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
  type ApiStore,
  type Scope,
  type State,
} from './storage';

export const webApiStore = (
  pool: Pool,
  projectPolicy?: ProjectAccessPolicy,
  assetPolicy?: ApiAssetPolicy,
  managed = false,
): ApiStore => {
  const allowed = async (
    connection: PoolConnection,
    id: string,
    createdBy: string,
    action: Scope['action'],
  ) => {
    if (!assetPolicy) return !managed;
    const actor = currentActor();
    return (
      (await assetPolicy({
        actor,
        action,
        asset: { id, createdBy, workspaceId: actor.workspaceId },
        transaction: projectPolicyTransaction(connection),
      })) === true
    );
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
          if (await allowed(connection, row.id, source.createdBy, 'read'))
            visible.push(summary(source));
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
        const [row] = apiProjectId
          ? await db
              .select()
              .from(webApiProjects)
              .where(
                and(
                  eq(webApiProjects.id, apiProjectId),
                  eq(webApiProjects.workspaceId, actor.workspaceId),
                ),
              )
              .for('update')
          : [];
        if (apiProjectId && !row && scope.action !== 'create') throw notFound('API 项目不存在');
        const source = row ? readSource(row.document, row.id, row.workspaceId) : undefined;
        if (
          apiProjectId &&
          !(await allowed(
            connection,
            apiProjectId,
            source?.createdBy ?? actor.subject,
            scope.action,
          ))
        )
          throw notFound('API 项目不存在');
        let inspect: State['inspect'];
        if (project) {
          const permitted = projectPolicy
            ? await projectPolicy({
                actor,
                action: scope.action === 'read' ? 'read' : 'write',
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
          if (row)
            await db.update(webApiProjects).set({ document }).where(eq(webApiProjects.id, row.id));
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
        return update.result;
      }),
  };
};
