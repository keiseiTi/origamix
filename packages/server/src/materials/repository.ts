import {
  validatePageAgainstMaterials,
  defaultMaterialValidationRuntime,
} from '../schema/validation/material-validation';
import type { Pool } from 'mysql2/promise';
import type { ApplicationDatabase } from '../database/database';
import { currentActor } from '../actor';
import { conflict, invalid } from '../errors';
import { and, eq, sql, gt, type SQLWrapper } from 'drizzle-orm';
import { isDeepStrictEqual } from 'node:util';
import { materialLibrary as local } from '../database/schema';
import { webMaterialLibrary as web } from '../database/mysql-schema';
import { webQueries, isMysqlDuplicate } from '../database/mysql-web';
import {
  materialKey,
  isMaterialPackage,
  type MaterialPackage,
  type MaterialSummary,
  type MaterialQuery,
  type MaterialList,
} from '@origamix/shared';

const decode = (document: string) => {
  const item: unknown = JSON.parse(document);
  if (!isMaterialPackage(item)) throw invalid('物料库记录无效');
  return item;
};
const duplicate = () => conflict('版本已发布，请使用新版本号');
const catalogQuery = (table: typeof local | typeof web, filter: MaterialQuery) => {
  const field = <T = string>(name: string) => {
    const value = sql<T>`json_extract(${table.document},${'$.' + name})`;
    return table === web ? sql<T>`json_unquote(${value})` : value;
  };
  const title = field('title'),
    description = field('description'),
    kind = field<MaterialPackage['kind']>('kind');
  const columns = {
    name: field('name'),
    version: field('version'),
    title,
    description,
    kind,
    origin: field<MaterialSummary['origin'] | null>('origin'),
  };
  const query = filter.query?.trim().toLowerCase();
  const contains = (column: SQLWrapper) => sql`instr(lower(${column}),${query})>0`;
  const where = and(
    filter.after ? gt(table.id, filter.after) : undefined,
    filter.kind ? eq(kind, filter.kind) : undefined,
    query
      ? sql`(${contains(table.id)} OR ${contains(title)} OR ${contains(description)})`
      : undefined,
  );
  return { columns, where };
};
const page = (rows: (Omit<MaterialSummary, 'origin'> & { origin?: string | null })[]) => ({
  items: rows.slice(0, 12).map((row) => ({ ...row, origin: row.origin ?? undefined })),
  next: rows.length > 12 ? materialKey(rows[11]!) : null,
});
export interface Library {
  list: (filter: MaterialQuery) => Promise<Pick<MaterialList, 'items' | 'next'>>;
  get: (key: string) => Promise<MaterialPackage | null>;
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
  const read = (key: string) => db.select().from(local).where(eq(local.id, key)).get();
  return {
    list: async (filter) => {
      const { columns, where } = catalogQuery(local, filter);
      return page(db.select(columns).from(local).where(where).orderBy(local.id).limit(13).all());
    },
    get: async (key) => {
      const row = read(key);
      return row ? decode(row.document) : null;
    },
    selected: async (item) => match(read(materialKey(item)), item),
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
      const stored = match(read(materialKey(item)), item);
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
    list: async (filter) => {
      const { columns, where } = catalogQuery(web, filter);
      return page(
        await db.select(columns).from(web).where(and(scope(), where)).orderBy(web.id).limit(13),
      );
    },
    get: async (key) => {
      const [row] = await db
        .select({ document: web.document })
        .from(web)
        .where(and(scope(), eq(web.id, key)));
      return row ? decode(row.document) : null;
    },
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
