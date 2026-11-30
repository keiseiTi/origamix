import { eq } from 'drizzle-orm';
import type { Pool } from 'mysql2/promise';
import { webModelSettings, type WebModelSettingsScope } from '../../database/mysql-schema';
import { webQueries } from '../../database/mysql-web';

export type WebModelSettingsRecord = Pick<
  typeof webModelSettings.$inferSelect,
  'model' | 'encryptedApiKey'
>;

export interface WebModelSettingsRepository {
  get: () => Promise<WebModelSettingsRecord | undefined>;
  save: (record: WebModelSettingsRecord) => Promise<void>;
}

export const createWebModelSettingsRepository = (
  pool: Pool,
  scope: WebModelSettingsScope,
): WebModelSettingsRepository => {
  const db = webQueries(pool);
  return {
    get: async () => {
      const [row] = await db
        .select({
          model: webModelSettings.model,
          encryptedApiKey: webModelSettings.encryptedApiKey,
        })
        .from(webModelSettings)
        .where(eq(webModelSettings.scope, scope));
      return row;
    },
    save: async (record) => {
      await db
        .insert(webModelSettings)
        .values({ scope, ...record })
        .onDuplicateKeyUpdate({ set: record });
    },
  };
};
