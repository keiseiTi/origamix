import { DatabaseSync } from 'node:sqlite';
import { ApplicationDatabase } from '../database/database';
import { modelProviderConfig, modelSettings } from '../database/schema';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { and, eq } from 'drizzle-orm';

export const copyEvaluationModel = (source: string, destination: string, override?: string) => {
  const connection = new DatabaseSync(source, { readOnly: true });
  try {
    const sourceDb = drizzle({ client: connection });
    const selection = sourceDb
      .select()
      .from(modelSettings)
      .where(eq(modelSettings.scope, 'local'))
      .get();
    if (!selection) throw new Error('MODEL_SETTINGS_MISSING');
    const config = sourceDb
      .select()
      .from(modelProviderConfig)
      .where(
        and(
          eq(modelProviderConfig.scope, 'local'),
          eq(modelProviderConfig.provider, selection.provider),
        ),
      )
      .get();
    if (!config) throw new Error('MODEL_CREDENTIAL_MISSING');
    if (override) {
      if (
        selection.provider !== 'deepseek' ||
        !['deepseek-flash', 'deepseek-v4-pro'].includes(override)
      )
        throw new Error('MODEL_UNSUPPORTED');
      selection.model = override;
    }
    const db = new ApplicationDatabase(destination);
    try {
      db.transaction((tx) => {
        tx.insert(modelSettings).values(selection).run();
        tx.insert(modelProviderConfig).values(config).run();
      });
    } finally {
      db.close();
    }
  } finally {
    connection.close();
  }
};
