import { fileURLToPath } from 'node:url';
import { mkdir } from 'node:fs/promises';
import { prepareTemplateArtifact } from '@origamix/server/template-artifact';
import { desktopRoot } from './build-options.ts';

export const assembleResources = async ({ templatePath = `${desktopRoot}dist/template` } = {}) => {
  await mkdir(`${desktopRoot}dist`, { recursive: true });
  await prepareTemplateArtifact({ targetTemplate: templatePath });
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await assembleResources({ templatePath: process.argv[2] });
}
