import { eq } from 'drizzle-orm';
import { currentActor } from '../actor';
import type { ApplicationDatabase } from '../database/database';
import { apiProjects, apiInstallationIndex } from '../database/schema';
import { conflict, notFound } from '../errors';
import { KeyedQueue } from '../infrastructure/keyed-queue';
import type { ProjectService, ApiInstallationFile } from '../projects/desktop/project-service';
import {
  encode,
  readInstallation,
  readSource,
  summary,
  fullAccess,
  type ApiStore,
  type Installation,
} from './storage';

export const desktopApiStore = (
  database: ApplicationDatabase,
  projects: ProjectService,
): ApiStore => {
  const queue = new KeyedQueue();
  const load = (id: string) =>
    database.orm.select().from(apiProjects).where(eq(apiProjects.id, id)).get()?.document;

  // The file owns the receipt. A crash after publication is repaired by the next read.
  const reconcile = (projectId: string, installation?: Installation) => {
    const sources =
      installation?.snapshot.services.flatMap((s) => (s.source ? [s.source] : [])) ?? [];
    const values = { sources: JSON.stringify(sources), checkedAt: new Date().toISOString() };
    database.orm
      .insert(apiInstallationIndex)
      .values({ projectId, ...values })
      .onConflictDoUpdate({ target: apiInstallationIndex.projectId, set: values })
      .run();
  };

  return {
    list: async () =>
      database.orm
        .select()
        .from(apiProjects)
        .all()
        .map((row) =>
          summary(readSource(row.document, row.id, currentActor().workspaceId), fullAccess),
        ),
    run: async (scope, action) => {
      const { apiProjectId, projectId } = scope;
      const apply = async (file?: ApiInstallationFile) => {
        const raw = apiProjectId ? load(apiProjectId) : undefined;
        if (apiProjectId && raw === undefined && scope.action !== 'create')
          throw notFound('API 项目不存在');
        const source =
          apiProjectId && raw !== undefined
            ? readSource(raw, apiProjectId, currentActor().workspaceId)
            : undefined;
        const baseline = file?.baseline;
        const installation =
          projectId && baseline !== undefined ? readInstallation(baseline, projectId) : undefined;
        const update = await action({ source, installation, inspect: file?.inspect });
        if (update.source && apiProjectId) {
          const document = encode(update.source);
          database.transaction((tx) => {
            const where = eq(apiProjects.id, apiProjectId);
            if (tx.select().from(apiProjects).where(where).get()?.document !== raw)
              throw conflict('API 项目已变化');
            if (raw === undefined)
              tx.insert(apiProjects).values({ id: apiProjectId, document }).run();
            else tx.update(apiProjects).set({ document }).where(where).run();
          });
        }
        if (update.installation && file) {
          await file.save(encode(update.installation), () => {
            if (apiProjectId && load(apiProjectId) !== raw) throw conflict('API 项目已变化');
          });
        }
        if (projectId) reconcile(projectId, update.installation ?? installation);
        return update.result;
      };
      const withSource = (file?: ApiInstallationFile) =>
        apiProjectId ? queue.run(apiProjectId, () => apply(file)) : apply(file);
      return projectId
        ? projects.withApiInstallation(
            projectId,
            scope.action !== 'read' && scope.action !== 'use',
            withSource,
          )
        : withSource();
    },
  };
};
