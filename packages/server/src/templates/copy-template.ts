import { cp, lstat } from 'node:fs/promises';
import { relative, sep } from 'node:path';

const rootFiles = new Set([
  'src',
  'index.html',
  'package.json',
  'vite.config.ts',
  'eslint.config.mjs',
  'tsconfig.json',
  'tsconfig.app.json',
  'tsconfig.node.json',
  'README.md',
  '.gitignore',
  'origamix.project.json',
]);
const excluded = new Set([
  'node_modules',
  'dist',
  '.git',
  '.cache',
  '.ds_store',
  'coverage',
  '.vite',
  '.origamix',
]);
const excludeEntry = (name: string) =>
  excluded.has(name.toLowerCase()) ||
  /^\.env(?:\.|$)/i.test(name) ||
  /\.(?:zip|tar|tgz|gz|bz2|xz|7z|rar|pem|key|p12|pfx)$/i.test(name);

// Use the same source-only template in development and packaged applications.
export const copyTemplate = async (source: string, target: string): Promise<void> => {
  await cp(source, target, {
    recursive: true,
    errorOnExist: true,
    force: false,
    filter: async (path) => {
      const parts = relative(source, path).split(sep);
      if (parts[0] && (!rootFiles.has(parts[0]) || parts.some(excludeEntry))) return false;
      return !(await lstat(path)).isSymbolicLink();
    },
  });
};
