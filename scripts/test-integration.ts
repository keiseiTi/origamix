import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPnpm } from './run-pnpm.ts';

const server = '@origamix/server';
const app = '@origamix/app';
const desktop = '@origamix/desktop';

const [scenario, host, ...extra] = process.argv.slice(2);
const usage =
  'Usage: pnpm test:integration <web [template] | desktop | template | dev desktop | dev web>';
const withTemplate = scenario === 'web' && host === 'template';
if (extra.length || (scenario !== 'dev' && host && !withTemplate)) throw new Error(usage);
if (
  (scenario === 'web' || (scenario === 'dev' && host === 'web')) &&
  !process.env.ORIGAMIX_TEST_MYSQL_URL?.trim()
)
  throw new Error('Set ORIGAMIX_TEST_MYSQL_URL to a disposable MySQL database');

if (withTemplate) {
  const archives = mkdtempSync(join(tmpdir(), 'origamix-test-archives-'));
  process.env.ORIGAMIX_TEST_ARCHIVE_DIR = archives;
  process.once('exit', () => rmSync(archives, { recursive: true, force: true }));
}

switch (scenario) {
  case 'web':
    runPnpm('build:web');
    runPnpm('--filter', app, 'test:web');
    runPnpm('--filter', app, 'test:web:projects');
    runPnpm('--filter', server, 'test:web:agent');
    if (withTemplate) runPnpm('--filter', server, 'test:template');
    break;
  case 'desktop':
    runPnpm('build');
    runPnpm('--filter', desktop, 'test:main');
    break;
  case 'template':
  case 'gate:internal':
    runPnpm('build:libs');
    runPnpm('--filter', server, 'build');
    runPnpm('--filter', server, scenario === 'template' ? 'test:template' : 'gate:agent');
    break;
  case 'dev':
    if (host !== 'desktop' && host !== 'web') throw new Error(usage);
    runPnpm('--filter', host === 'desktop' ? desktop : server, 'test:dev');
    break;
  default:
    throw new Error(usage);
}
