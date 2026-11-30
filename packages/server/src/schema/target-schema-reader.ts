import { lstat, readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative } from 'node:path';
import type { OrigamixPageSchema } from '@origamix/shared';
import type { FileSchemaPageRef } from './schema-contracts';
import { invalid } from '../errors';

export const targetSchemaPath = (page: FileSchemaPageRef): string => {
  return join(
    page.projectPath,
    page.relativePath ?? join('src', 'pages', page.slug),
    'schema.json',
  );
};
export const assertTargetOwned = async (page: FileSchemaPageRef): Promise<void> => {
  const project = await realpath(page.projectPath);
  const parent = await realpath(dirname(targetSchemaPath(page)));
  const fromProject = relative(project, parent);
  if (
    fromProject === '..' ||
    fromProject.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) ||
    isAbsolute(fromProject)
  )
    throw invalid('页面目标路径不属于当前项目');
  try {
    if ((await lstat(targetSchemaPath(page))).isSymbolicLink())
      throw invalid('页面目标 Schema 不能是符号链接');
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
};

export const readTargetSchema = async (page: FileSchemaPageRef): Promise<OrigamixPageSchema> => {
  await assertTargetOwned(page);
  return JSON.parse(await readFile(targetSchemaPath(page), 'utf8')) as OrigamixPageSchema;
};
