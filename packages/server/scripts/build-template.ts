import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareWebTemplate } from './template-download.ts';

const output = fileURLToPath(new URL('../../../dist/web-template', import.meta.url));
const { body, sha256, version } = await prepareWebTemplate();
const file = `origamix-template-${version}.zip`;
await mkdir(output, { recursive: true });
await writeFile(join(output, file), body);
await writeFile(
  join(output, 'manifest.json'),
  `${JSON.stringify({ version, file, sha256, size: body.length }, null, 2)}\n`,
);
console.info(`Web template: ${join(output, file)}`);
