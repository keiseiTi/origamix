import { buildWorkbench } from './lib/build-workbench.ts';
import { runPnpm } from './run-pnpm.ts';

runPnpm('build:libs');
buildWorkbench();
runPnpm('--filter', '@origamix/server', 'build:template');
