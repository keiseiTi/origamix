import {
  validatePageAgainstMaterials,
  defaultMaterialValidationRuntime,
} from '../schema/validation/material-validation';
import type { Pool } from 'mysql2/promise';
import type { ApplicationDatabase } from '../database/database';
import { currentActor } from '../actor';
import { conflict, invalid } from '../errors';
import { and, eq, sql } from 'drizzle-orm';
import { isDeepStrictEqual } from 'node:util';
import { materialLibrary as local } from '../database/schema';
import { webMaterialLibrary as web } from '../database/mysql-schema';
import { webQueries, isMysqlDuplicate } from '../database/mysql-web';
import { materialKey, isMaterialPackage, type MaterialPackage } from '@origamix/shared';

const decode = (document: string) => {
  const item: unknown = JSON.parse(document);
  if (!isMaterialPackage(item)) throw invalid('物料库记录无效');
  return item;
};
const duplicate = () => conflict('版本已发布，请使用新版本号');
export interface Library {
  list: () => Promise<MaterialPackage[]>;
  publish: (item: MaterialPackage) => Promise<void>;
  selected: (item: MaterialPackage) => Promise<MaterialPackage>;
  remove: (item: MaterialPackage) => Promise<void>;
}
const stale = () => conflict('该物料版本已删除或内容已变化，请刷新后重试');
const match = (row: { document: string } | undefined, item: MaterialPackage) => {
  if (!row) throw stale();
  const stored = decode(row.document);
  if (!isDeepStrictEqual(stored, item)) throw stale();
  return stored;
};
export const localLibrary = ({ orm: db }: ApplicationDatabase): Library => {
  const read = (item: MaterialPackage) =>
    db
      .select()
      .from(local)
      .where(eq(local.id, materialKey(item)))
      .get();
  return {
    list: async () =>
      db
        .select()
        .from(local)
        .orderBy(local.id)
        .all()
        .map((row) => decode(row.document)),
    selected: async (item) => match(read(item), item),
    publish: async (item) => {
      validate(item);
      const result = db
        .insert(local)
        .values({ id: materialKey(item), document: JSON.stringify(item) })
        .onConflictDoNothing()
        .run();
      if (!result.changes) throw duplicate();
    },
    remove: async (item) => {
      const stored = match(read(item), item);
      if (
        !db
          .delete(local)
          .where(and(eq(local.id, materialKey(item)), eq(local.document, JSON.stringify(stored))))
          .run().changes
      )
        throw stale();
    },
  };
};
export const webLibrary = (pool: Pool): Library => {
  const db = webQueries(pool);
  const scope = () => eq(web.owner, currentActor().subject);
  const where = (item: MaterialPackage) => and(scope(), eq(web.id, materialKey(item)));
  const selected = async (item: MaterialPackage) =>
    match((await db.select({ document: web.document }).from(web).where(where(item)))[0], item);
  return {
    list: async () =>
      (await db.select({ document: web.document }).from(web).where(scope()).orderBy(web.id)).map(
        (row) => decode(row.document),
      ),
    selected,
    publish: async (item) => {
      validate(item);
      try {
        await db.insert(web).values({
          owner: currentActor().subject,
          id: materialKey(item),
          document: JSON.stringify(item),
        });
      } catch (e) {
        if (isMysqlDuplicate(e)) throw duplicate();
        throw e;
      }
    },
    remove: async (item) => {
      const stored = await selected(item);
      const [result] = await db
        .delete(web)
        .where(and(where(item), sql`BINARY ${web.document} = ${JSON.stringify(stored)}`));
      if (!result.affectedRows) throw stale();
    },
  };
};

const validate = (item: MaterialPackage) => {
  if (item.kind === 'schema') {
    const check = validatePageAgainstMaterials(item.block.schema, [
      defaultMaterialValidationRuntime.materialSet,
    ]);
    if (!check.valid) throw invalid('Schema 物料校验失败：' + check.errors[0]?.message);
  }
};
