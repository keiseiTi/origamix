import { checkApplicationApis, checkPageAssets } from '../shared/project-assets';
import { materialFiles, projectFile } from '../../materials/install';
import { createHash } from 'node:crypto';
import {
  resolveProjectStack,
  emptyProjectApi,
  type ProjectApiDocument,
  type ProjectManifest,
  type OrigamixPageSchema,
  type ProjectExportSnapshot,
  type ProjectExportFile,
} from '@origamix/shared';
import { ApiError, invalid } from '../../errors';
import type { WorkingSchemaReadResult } from '../../schema/schema-contracts';
import { pageComponentSource } from '../shared/page-component';

const file = (path: string, text: string): ProjectExportFile => ({
  path,
  text,
  sha256: createHash('sha256').update(text).digest('hex'),
});

export const captureProjectExport = async (
  manifest: ProjectManifest,
  readPage: (pageId: string, index: number) => Promise<WorkingSchemaReadResult>,
  api: ProjectApiDocument = emptyProjectApi(manifest.projectId),
) => {
  if (api.projectId !== manifest.projectId) throw invalid('项目 API 归属不一致');
  checkApplicationApis(manifest, api);
  const pages: { slug: string; schema: OrigamixPageSchema }[] = [];
  const unsaved: { pageId: string; name: string }[] = [];
  for (const [index, page] of manifest.pages.entries()) {
    const working = await readPage(page.pageId, index);
    if (working.workingHash !== working.savedSchemaHash)
      unsaved.push({ pageId: page.pageId, name: page.name });
    else pages.push({ slug: page.slug, schema: working.schema });
  }
  if (unsaved.length)
    throw new ApiError(
      `请先保存页面版本：${unsaved.map(({ name }) => name).join('、')}`,
      409,
      409,
      { unsavedPages: unsaved },
    );
  for (const page of pages) checkPageAssets(manifest, api, page.schema, page.slug);
  return { manifest, pages, ...(api.revision ? { api } : {}) };
};

export const buildProjectSnapshot = (
  { manifest, pages, api }: Awaited<ReturnType<typeof captureProjectExport>>,
  template: ProjectExportSnapshot['template'],
): ProjectExportSnapshot => {
  const code = manifest.code;
  if (!code) throw invalid('项目标识缺失');
  const stack = resolveProjectStack(manifest);
  const files = pages.flatMap(({ slug, schema }) => {
    const directory = `src/${manifest.pageDirectory}/${slug}`;
    return [
      file(`${directory}/index.tsx`, pageComponentSource(slug, stack, manifest.pageDirectory)),
      file(`${directory}/schema.json`, `${JSON.stringify(schema, null, 2)}\n`),
    ];
  });
  if (api) files.push(file('origamix.api.json', JSON.stringify(api) + '\n'));
  for (const item of manifest.installedMaterials ?? [])
    for (const asset of materialFiles(item)) files.push(file(asset.path, asset.text));
  files.push(file('origamix.project.json', `${JSON.stringify(projectFile(manifest), null, 2)}\n`));
  return { projectId: manifest.projectId, code, template, files };
};
