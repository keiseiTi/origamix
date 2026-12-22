import { sql, type SQLWrapper } from 'drizzle-orm';

export const jsonValue = (column: SQLWrapper, key: string) =>
  sql<unknown>`JSON_EXTRACT(${column}, ${'$.' + key})`;
export const jsonText = (column: SQLWrapper, key: string) =>
  sql<string>`JSON_UNQUOTE(${jsonValue(column, key)})`;
export const mergeJson = (column: SQLWrapper, patch: object) =>
  sql`JSON_MERGE_PATCH(${column}, ${JSON.stringify(patch)})`;
