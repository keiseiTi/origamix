import { runPnpm } from './run-pnpm.ts';

const platform = process.platform === 'win32' ? 'win' : 'mac';
const [target = platform, ...args] = process.argv.slice(2);
if (target !== 'mac' && target !== 'win' && target !== 'dir')
  throw new Error(`Unknown Desktop target: ${target}`);
const packageScript = target === 'dir' && platform === 'win' ? 'win:dir' : target;
runPnpm('release:registry');
runPnpm(target === 'dir' ? 'build' : 'check');
runPnpm('--filter', '@origamix/desktop', `package:${packageScript}`, ...args);
