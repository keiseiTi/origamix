import { materialFiles } from '../../materials/install';
import { createHash } from 'node:crypto';
import {
  resolveProjectStack,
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
) => {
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
  return { manifest, pages };
};

export const buildProjectSnapshot = (
  { manifest, pages }: Awaited<ReturnType<typeof captureProjectExport>>,
  template: ProjectExportSnapshot['template'],
): ProjectExportSnapshot => {
  const code = manifest.code;
  if (!code) throw invalid('项目标识缺失');
  const stack = resolveProjectStack(manifest);
  const files = pages.flatMap(({ slug, schema }) => {
    const directory = `src/${manifest.pageDirectory}/${slug}`;
    return [
      file(`${directory}/index.tsx`, pageComponentSource(slug, stack)),
      file(`${directory}/schema.json`, `${JSON.stringify(schema, null, 2)}\n`),
    ];
  });
  for (const item of manifest.installedMaterials ?? [])
    for (const asset of materialFiles(item)) files.push(file(asset.path, asset.text));
  files.push(file('origamix.project.json', `${JSON.stringify(manifest, null, 2)}\n`));
  return { projectId: manifest.projectId, code, template, files };
};
