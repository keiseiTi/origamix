import { lstat, mkdir, readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import type { ProjectApiDocument } from '@origamix/shared';
import { metadataPath } from '../../schema/metadata-path';
import { createFileAtomically, writeFileAtomically } from '../../infrastructure/atomic-file';
import { conflict, invalid } from '../../errors';
import { readApiDocument, reviseApiDocument } from '../shared/project-assets';

const read = async (path: string) => {
  const stat = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!stat) return;
  if (!stat.isFile() || stat.size > 2 * 1024 * 1024) throw invalid('项目 API 必须是有效的普通文件');
  return readFile(path, 'utf8');
};

// A downloaded document seeds Working. Only a later explicit Apply may change the target.
export const loadApi = async (root: string, projectId: string) => {
  const path = await metadataPath(root, 'api.json');
  const draft = await read(path);
  const source = draft ?? (await read(join(root, 'origamix.api.json')));
  let value: unknown;
  if (source !== undefined) {
    try {
      value = JSON.parse(source);
    } catch {
      throw invalid('项目 API 文档不是有效 JSON');
    }
  }
  return { document: readApiDocument(projectId, value), draft, path };
};
export const saveApi = async (
  root: string,
  projectId: string,
  input: ProjectApiDocument,
  verify: () => Promise<void>,
  review: (current: ProjectApiDocument) => Promise<unknown>,
) => {
  const { path, document, draft } = await loadApi(root, projectId);
  await review(document);
  const next = reviseApiDocument(document, input);
  const text = JSON.stringify(next) + '\n';
  if (Buffer.byteLength(text) > 2 * 1024 * 1024) throw invalid('项目 API 文档过大');
  await mkdir(dirname(path), { recursive: true });
  const recheck = async () => {
    await verify();
    const current = await loadApi(root, projectId);
    if (
      path !== current.path ||
      draft !== current.draft ||
      JSON.stringify(document) !== JSON.stringify(current.document)
    )
      throw conflict('项目 API 文件已变化，请重新读取');
  };
  if (draft === undefined) {
    await recheck();
    await createFileAtomically(path, text).catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'EEXIST') throw conflict('项目 API 文件已存在，请重新读取');
      throw e;
    });
  } else await writeFileAtomically(path, text, recheck);
  return next;
};
