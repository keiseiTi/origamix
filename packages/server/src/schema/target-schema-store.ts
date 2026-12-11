import { writeJsonAtomically } from '../infrastructure/atomic-file';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { OrigamixPageSchema } from '@origamix/shared';
import type { FileSchemaPageRef } from './schema-contracts';
import { assertTargetOwned, readTargetSchema, targetSchemaPath } from './target-schema-reader';

export class TargetSchemaStore {
  pathFor = targetSchemaPath;
  read = readTargetSchema;

  async write(
    page: FileSchemaPageRef,
    schema: OrigamixPageSchema,
    beforeRename?: () => Promise<void>,
  ): Promise<void> {
    const target = this.pathFor(page);
    await mkdir(dirname(target), { recursive: true });
    await assertTargetOwned(page);
    await writeJsonAtomically(target, schema, beforeRename);
  }
}
