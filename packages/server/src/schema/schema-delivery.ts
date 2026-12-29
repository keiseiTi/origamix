import {
  checkApplicationApis,
  checkPageAssets,
  deliveryEnvironments,
} from '../projects/shared/project-assets';
import { loadApi } from '../projects/desktop/load-project-api';
import { isFileSchemaPage } from './schema-contracts';
import { ProjectManifestStore } from '../projects/desktop/project-manifest-store';
import { requireCompatibleSchema } from './schema-compatibility';
import { readTargetSchema } from './target-schema-reader';
import { hashSchema } from './schema-hash';
import type { WorkingSchemaFile } from './schema-storage';
import { invalid, notFound } from '../errors';
import type { OrigamixPageSchema } from '@origamix/shared';
import type { SchemaPageRef } from './schema-contracts';
import { validateWritableSchema } from './validation/schema-validation';

export const validateDelivery = async (page: SchemaPageRef, schema: OrigamixPageSchema) => {
  await validateWritableSchema(page, schema, new Set(Object.keys(schema.flows)), undefined, true);
  for (const [flowId, flow] of Object.entries(schema.flows)) {
    for (const node of Object.values(flow.nodes)) {
      const contract = node.props.apiContract;
      if (
        node.type === 'interfaceRequest' &&
        contract &&
        typeof contract === 'object' &&
        'mockJson' in contract
      )
        throw invalid(
          '流程 ' + flowId + ' 的节点 ' + node.id + ' 仍使用模拟数据，请先切换至真实接口',
        );
    }
  }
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
    const api =
      isFileSchemaPage(page) && manifest
        ? (await loadApi(page.projectPath, manifest.projectId)).document
        : await page.persistence?.apiDocument?.();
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
