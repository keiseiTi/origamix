import { runPnpm } from '../run-pnpm.ts';

export const buildWorkbench = () => {
  runPnpm('--filter', '@origamix/server', 'build');
  runPnpm('--filter', '@origamix/app', 'build');
};

export const buildDesktop = () => {
  buildWorkbench();
  runPnpm('--filter', '@origamix/desktop', 'build');
};
