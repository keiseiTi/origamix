import { hashJson } from '../../infrastructure/json-hash';
import { mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import type { ProjectApiDocument } from '@origamix/shared';
import { metadataPath } from '../../schema/metadata-path';
import { createFileAtomically, writeFileAtomically } from '../../infrastructure/atomic-file';
import { conflict, invalid } from '../../errors';
import { reviseApiDocument } from '../shared/project-assets';

import { loadApi, readApiFile as read } from './load-project-api';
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
    const baseline = await metadataPath(root, 'api-baseline');
    const target = await read(join(root, 'origamix.api.json'));
    await writeFileAtomically(baseline, hashJson(target ?? null), recheck);
    await recheck();
    await createFileAtomically(path, text).catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'EEXIST') throw conflict('项目 API 文件已存在，请重新读取');
      throw e;
    });
  } else {
    // An interrupted Apply can leave the published target ahead of its baseline.
    // Preserve proof of that exact publication before replacing the old draft.
    const targetPath = join(root, 'origamix.api.json');
    if ((await read(targetPath)) === draft) {
      const baseline = await metadataPath(root, 'api-baseline');
      const digest = hashJson(draft);
      if ((await read(baseline)) !== digest) {
        await writeFileAtomically(baseline, digest, async () => {
          await recheck();
          if (
            (await metadataPath(root, 'api-baseline')) !== baseline ||
            (await read(targetPath)) !== draft
          )
            throw conflict('项目 API 文件已变化，请重新读取');
        });
      }
    }
    await writeFileAtomically(path, text, recheck);
  }
  return next;
};

export const applyApi = async (
  root: string,
  projectId: string,
  revision: number,
  verify: () => Promise<void>,
) => {
  const { document, draft } = await loadApi(root, projectId);
  if (!revision || revision !== document.revision) throw conflict('API 修订号已变化，请重新打开');
  const path = join(root, 'origamix.api.json');
  const target = await read(path);
  if (!draft) return document;
  const baseline = await metadataPath(root, 'api-baseline');
  const expected = await read(baseline);
  const recheck = async () => {
    await verify();
    if (
      (await loadApi(root, projectId)).draft !== draft ||
      (await metadataPath(root, 'api-baseline')) !== baseline
    )
      throw conflict('项目 API 工作副本已变化');
  };
  if (target !== draft) {
    if ((expected ?? hashJson(null)) !== hashJson(target ?? null))
      throw conflict('项目 API 文件已被外部修改，请先核对 origamix.api.json');
    await recheck();
    if (target === undefined) await createFileAtomically(path, draft);
    else
      await writeFileAtomically(path, draft, async () => {
        await recheck();
        if ((await read(path)) !== target) throw conflict('项目 API 文件已变化：origamix.api.json');
      });
  }
  // Retry after interruption between target publication and baseline update.
  await writeFileAtomically(baseline, hashJson(draft), async () => {
    await recheck();
    if ((await read(path)) !== draft) throw conflict('项目 API 应用后校验失败');
  });
  return document;
};
