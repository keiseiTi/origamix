import { readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { resolveProjectStack, validateResolvedProjectStack } from '@origamix/shared';
import { copyTemplate } from '../src/templates/copy-template';

export interface TemplateArtifactInput {
  sourceTemplate?: string;
  targetTemplate: string;
  sharedPackage?: string;
  runtimePackage?: string;
  materialsPackage?: string;
}

export const prepareTemplateArtifact = async ({
  sourceTemplate = fileURLToPath(new URL('../../template', import.meta.url)),
  targetTemplate,
  sharedPackage = fileURLToPath(new URL('../../shared', import.meta.url)),
  runtimePackage = fileURLToPath(new URL('../../runtime', import.meta.url)),
  materialsPackage = fileURLToPath(new URL('../../materials', import.meta.url)),
}: TemplateArtifactInput) => {
  validateResolvedProjectStack(
    resolveProjectStack(
      JSON.parse(await readFile(join(sourceTemplate, 'origamix.project.json'), 'utf8')),
    ),
  );
  const sharedManifest = JSON.parse(await readFile(join(sharedPackage, 'package.json'), 'utf8'));
  const runtimeManifest = JSON.parse(await readFile(join(runtimePackage, 'package.json'), 'utf8'));
  const materialManifest = JSON.parse(
    await readFile(join(materialsPackage, 'package.json'), 'utf8'),
  );
  const templateManifest = JSON.parse(await readFile(join(sourceTemplate, 'package.json'), 'utf8'));
  if (
    sharedManifest.version !== templateManifest.version ||
    runtimeManifest.version !== templateManifest.version ||
    materialManifest.version !== templateManifest.version
  )
    throw new Error('Template artifact versions do not match the supported project stack');
  await rm(targetTemplate, { recursive: true, force: true });
  await copyTemplate(sourceTemplate, targetTemplate);
  const packagePath = join(targetTemplate, 'package.json');
  const manifest = JSON.parse(await readFile(packagePath, 'utf8'));
  manifest.dependencies['@origamix/shared'] = sharedManifest.version;
  manifest.dependencies['@origamix/runtime'] = runtimeManifest.version;
  manifest.dependencies['@origamix/materials'] = materialManifest.version;
  await writeFile(packagePath, `${JSON.stringify(manifest, null, 2)}\n`);
};
