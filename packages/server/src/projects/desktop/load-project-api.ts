import { readInstallation } from '../../api-center/storage';
import { hashJson } from '../../infrastructure/json-hash';
import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { metadataPath } from '../../schema/metadata-path';
import { invalid } from '../../errors';
import { readApiDocument } from '../shared/project-assets';
export const readApiFile = async (path: string) => {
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
  const draft = await readApiFile(path);
  const source = draft ?? (await readApiFile(join(root, 'origamix.api.json')));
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

export const readDesktopSnapshot = async (root: string, projectId: string) => {
  const path = await metadataPath(root, 'api-installation.json');
  const text =
    (await readApiFile(path)) ?? (await readApiFile(join(root, 'origamix.contracts.json')));
  return text === undefined ? undefined : readInstallation(text, projectId).snapshot;
};

export const publishedDigest = async (root: string) =>
  hashJson([
    (await readApiFile(join(root, 'origamix.contracts.json'))) ?? null,
    (await readApiFile(join(root, 'origamix.requests.json'))) ?? null,
  ]);
