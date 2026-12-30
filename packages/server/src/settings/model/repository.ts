import { actorKey } from '../../actor';
import { and, eq } from 'drizzle-orm';
import type { Pool } from 'mysql2/promise';
import type { ApplicationDatabase } from '../../database/database';
import { modelSettings, modelProviderConfig } from '../../database/schema';
import {
  webModelSettings,
  modelProviderConfig as webConfig,
  type WebModelSettingsScope,
} from '../../database/mysql-schema';
import { inWebTransaction, webQueries } from '../../database/mysql-web';

export type Selection = { provider: string; model: string };
export type ProviderConfig = {
  provider: string;
  workspaceId: string | null;
  encryptedApiKey: string;
};
export interface ModelRepository {
  get: () => Promise<{ selection?: Selection; configs: ProviderConfig[] }>;
  save: (selection: Selection, config?: ProviderConfig, erase?: string) => Promise<void>;
}

export const sqliteModelRepository = (database: ApplicationDatabase): ModelRepository => {
  const scope = 'local';
  return {
    get: async () => ({
      selection: database.orm
        .select()
        .from(modelSettings)
        .where(eq(modelSettings.scope, scope))
        .get(),
      configs: database.orm
        .select()
        .from(modelProviderConfig)
        .where(eq(modelProviderConfig.scope, scope))
        .all(),
    }),
    save: async (selection, config, erase) =>
      database.transaction((tx) => {
        const updatedAt = new Date().toISOString();
        if (config) {
          const row = { ...config, scope, updatedAt };
          tx.insert(modelProviderConfig)
            .values(row)
            .onConflictDoUpdate({
              target: [modelProviderConfig.scope, modelProviderConfig.provider],
              set: row,
            })
            .run();
        }
        if (erase)
          tx.delete(modelProviderConfig)
            .where(
              and(eq(modelProviderConfig.scope, scope), eq(modelProviderConfig.provider, erase)),
            )
            .run();
        const row = { ...selection, scope, updatedAt };
        tx.insert(modelSettings)
          .values(row)
          .onConflictDoUpdate({ target: modelSettings.scope, set: row })
          .run();
      }),
  };
};

export const mysqlModelRepository = (pool: Pool, scope: WebModelSettingsScope): ModelRepository => {
  const db = webQueries(pool);
  const owner = actorKey();
  return {
    get: async () => ({
      selection: (
        await db
          .select()
          .from(webModelSettings)
          .where(and(eq(webModelSettings.actorKey, owner), eq(webModelSettings.scope, scope)))
      )[0],
      configs: await db
        .select()
        .from(webConfig)
        .where(and(eq(webConfig.actorKey, owner), eq(webConfig.scope, scope))),
    }),
    save: (selection, config, erase) =>
      inWebTransaction(pool, async (conn) => {
        const tx = webQueries(conn);
        const updatedAt = new Date().toISOString();
        if (config) {
          const row = { ...config, scope, updatedAt, actorKey: owner };
          await tx.insert(webConfig).values(row).onDuplicateKeyUpdate({ set: row });
        }
        if (erase)
          await tx
            .delete(webConfig)
            .where(
              and(
                eq(webConfig.scope, scope),
                eq(webConfig.actorKey, owner),
                eq(webConfig.provider, erase),
              ),
            );
        const row = { ...selection, scope, updatedAt, actorKey: owner };
        await tx.insert(webModelSettings).values(row).onDuplicateKeyUpdate({ set: row });
      }),
  };
};
