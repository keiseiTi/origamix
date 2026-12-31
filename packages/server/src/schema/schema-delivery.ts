import { compileProjectApi } from '../api-center/execution';
import {
  checkApplicationApis,
  checkPageAssets,
  deliveryEnvironments,
} from '../projects/shared/project-assets';
import { readDesktopSnapshot, loadApi } from '../projects/desktop/load-project-api';
import { isFileSchemaPage } from './schema-contracts';
import { ProjectManifestStore } from '../projects/desktop/project-manifest-store';
import { requireCompatibleSchema } from './schema-compatibility';
import { readTargetSchema } from './target-schema-reader';
import { hashSchema } from './schema-hash';
import type { WorkingSchemaFile } from './schema-storage';
import { notFound } from '../errors';
import type { OrigamixPageSchema } from '@origamix/shared';
import type { SchemaPageRef } from './schema-contracts';
import { validateWritableSchema } from './validation/schema-validation';

export const validateDelivery = async (page: SchemaPageRef, schema: OrigamixPageSchema) => {
  await validateWritableSchema(page, schema, new Set(Object.keys(schema.flows)), undefined, true);
};

// Inspect retained data without initializing a draft for an unopened file.
export const inspectDeliveryState = async (
  page: SchemaPageRef,
  working: WorkingSchemaFile | null | undefined,
) => {
  if (working) {
    const manifest = isFileSchemaPage(page)
      ? await new ProjectManifestStore().readManifest(page.projectPath)
      : page.persistence?.manifest;
    const snapshot =
      isFileSchemaPage(page) && manifest
        ? await readDesktopSnapshot(page.projectPath, manifest.projectId)
        : await page.persistence?.apiSnapshot?.();
    const api =
      (await compileProjectApi(snapshot)) ??
      (isFileSchemaPage(page) && manifest
        ? (await loadApi(page.projectPath, manifest.projectId)).document
        : await page.persistence?.apiDocument?.());
    if (manifest && api) {
      const refs = checkApplicationApis(manifest, api);
      const slug = manifest.pages.find((p) => p.pageId === page.pageId)?.slug ?? page.pageId;
      checkPageAssets(manifest, api, working.schema, slug, refs);
      deliveryEnvironments(api, refs);
    }
    await validateDelivery(page, working.schema);
  }
  const issues: string[] = [];
  if (working && working.workingHash !== working.savedSchemaHash) issues.push('草稿尚未保存');
  if (isFileSchemaPage(page)) {
    const target = requireCompatibleSchema(await readTargetSchema(page));
    const hash = hashSchema(target);
    if (working && hash !== working.savedSchemaHash)
      issues.push(
        hash !== working.baselineHash
          ? '项目文件已被外部修改：' + (page.relativePath ?? page.slug) + '/schema.json'
          : '已保存版本尚未应用',
      );
    if (!working || hash !== working.workingHash) await validateDelivery(page, target);
  } else if (!working) throw notFound('缺少页面草稿');
  return { issues };
};
