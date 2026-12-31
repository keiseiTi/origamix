import { readInstallation } from '../../api-center/storage';
import { compileProjectApi, deliveryFiles, type ProjectCalls } from '../../api-center/execution';
import { hashJson } from '../../infrastructure/json-hash';
import { mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import type { ProjectApiDocument } from '@origamix/shared';
import { metadataPath } from '../../schema/metadata-path';
import { createFileAtomically, writeFileAtomically } from '../../infrastructure/atomic-file';
import { conflict, invalid } from '../../errors';
import { reviseApiDocument } from '../shared/project-assets';

import {
  readDesktopSnapshot,
  publishedDigest,
  loadApi,
  readApiFile as read,
} from './load-project-api';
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
// The installation and its receipts share one atomic file, separate from the legacy API catalog.
export const openApiInstallation = async (
  root: string,
  projectId: string,
  write: boolean,
  verify: () => Promise<void>,
) => {
  const path = await metadataPath(root, 'api-installation.json');
  const draft = await read(path);
  const source = join(root, 'origamix.contracts.json');
  const baseline = draft ?? (await read(source));
  const save = async (text: string, checkSource: () => void) => {
    if (!write) throw invalid('未授权写入应用接口');
    const recheck = async () => {
      await verify();
      if (
        (await metadataPath(root, 'api-installation.json')) !== path ||
        (await read(path)) !== draft ||
        (draft === undefined && (await read(source)) !== baseline)
      )
        throw conflict('应用接口文件已变化，请重新读取');
      checkSource();
    };
    await mkdir(dirname(path), { recursive: true });
    await recheck();
    if (draft !== undefined) return writeFileAtomically(path, text, recheck);
    // A reopened ZIP may be edited before its first Apply. Trust only the exact exported pair.
    if (baseline !== undefined) {
      const hashes = await metadataPath(root, 'requests-baseline');
      if ((await read(hashes)) === undefined) {
        const original = await compileProjectApi(readInstallation(baseline, projectId).snapshot);
        if (!original) throw invalid('项目接口快照缺失');
        const files = deliveryFiles(original);
        for (const file of files) {
          if ((await read(join(root, file.path))) !== file.text)
            throw conflict(file.path + ' 已被外部修改，请先核对文件');
        }
        await recheck();
        await createFileAtomically(
          hashes,
          JSON.stringify(files.map((file) => hashJson(file.text))),
        );
      }
    }
    await recheck();
    await createFileAtomically(path, text).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'EEXIST') throw conflict('应用接口文件已存在，请重新读取');
      throw error;
    });
  };
  return { baseline, save };
};

export const applyRequests = async (
  root: string,
  calls: ProjectCalls,
  verify: () => Promise<void>,
) => {
  const targets = deliveryFiles(calls);
  const baseline = await metadataPath(root, 'requests-baseline');
  const stored = await read(baseline);
  let expected: unknown;
  try {
    expected = JSON.parse(stored ?? '[]');
  } catch {
    throw conflict('接口交付文件基线损坏，请先核对文件');
  }
  if (
    !Array.isArray(expected) ||
    (stored !== undefined &&
      (expected.length !== targets.length || expected.some((hash) => typeof hash !== 'string')))
  )
    throw conflict('接口交付文件基线无效，请先核对文件');
  const sourceHash = hashJson(calls.snapshot);
  const verifySource = async () => {
    await verify();
    if (
      (await metadataPath(root, 'requests-baseline')) !== baseline ||
      hashJson((await readDesktopSnapshot(root, calls.projectId)) ?? null) !== sourceHash
    )
      throw conflict('项目接口版本已变化，请重新应用');
  };
  // Preflight both files before writing either. After interruption each must be the previous
  // publication or the exact requested bytes. Never accept a third version as a new baseline.
  const files = await Promise.all(
    targets.map(async ({ path, text }, index) => {
      const file = join(root, path);
      const current = await read(file);
      if (current !== text && hashJson(current ?? null) !== (expected[index] ?? hashJson(null)))
        throw conflict(path + ' 已被外部修改，请先核对文件');
      return { file, current, text };
    }),
  );
  for (const { file, current, text } of files) {
    if (current === text) continue;
    await verifySource();
    if (current === undefined) await createFileAtomically(file, text);
    else
      await writeFileAtomically(file, text, async () => {
        await verifySource();
        if ((await read(file)) !== current) throw conflict('接口交付文件已变化');
      });
  }
  const digest = hashJson(targets.map((item) => item.text));
  await writeFileAtomically(
    baseline,
    JSON.stringify(targets.map((item) => hashJson(item.text))),
    async () => {
      await verifySource();
      if ((await publishedDigest(root)) !== digest) throw conflict('接口文件应用后校验失败');
    },
  );
  return digest;
};
