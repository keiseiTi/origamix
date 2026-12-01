import { buildDesktop } from './lib/build-workbench.ts';
import { runPnpm } from './run-pnpm.ts';

runPnpm('build:libs');
buildDesktop();
