import {
  validatePageAgainstMaterials,
  defaultMaterialValidationRuntime,
} from '../schema/validation/material-validation';
import type { Pool } from 'mysql2/promise';
import type { ApplicationDatabase } from '../database/database';
import { currentActor } from '../actor';
import { conflict, invalid } from '../errors';
import { isMysqlDuplicate } from '../database/mysql-web';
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
  remove: (key: string) => Promise<void>;
}
export const localLibrary = ({ connection: db }: ApplicationDatabase): Library => ({
  list: async () =>
    db
      .prepare('SELECT document FROM material_library ORDER BY id')
      .all()
      .map((row) => decode(String(row.document))),
  publish: async (item) => {
    validate(item);
    const result = db
      .prepare('INSERT INTO material_library (id,document) VALUES(?,?) ON CONFLICT(id) DO NOTHING')
      .run(materialKey(item), JSON.stringify(item));
    if (!result.changes) throw duplicate();
  },
  remove: async (key) => {
    db.prepare('DELETE FROM material_library WHERE id=?').run(key);
  },
});
export const webLibrary = (pool: Pool): Library => ({
  list: async () => {
    const [rows] = await pool.execute<import('mysql2/promise').RowDataPacket[]>(
      'SELECT document FROM material_library WHERE owner=? ORDER BY id',
      [currentActor().subject],
    );
    return rows.map((row) => decode(row.document));
  },
  publish: async (item) => {
    validate(item);
    try {
      await pool.execute('INSERT INTO material_library (owner,id,document) VALUES(?,?,?)', [
        currentActor().subject,
        materialKey(item),
        JSON.stringify(item),
      ]);
    } catch (e) {
      if (isMysqlDuplicate(e)) throw duplicate();
      throw e;
    }
  },
  remove: async (key) => {
    await pool.execute('DELETE FROM material_library WHERE owner=? AND id=?', [
      currentActor().subject,
      key,
    ]);
  },
});

const validate = (item: MaterialPackage) => {
  if (item.kind === 'schema') {
    const check = validatePageAgainstMaterials(item.block.schema, [
      defaultMaterialValidationRuntime.materialSet,
    ]);
    if (!check.valid) throw invalid('Schema 物料校验失败：' + check.errors[0]?.message);
  }
};
