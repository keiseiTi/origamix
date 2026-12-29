import type { Rule } from 'eslint';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const root = resolve(import.meta.dirname, '../..');

// Read the workspace manifests once. A clean checkout need not have built dist yet.
const packages = new Map<
  string,
  { directory: string; dependencies: Set<string>; entries: Set<string> }
>();
for (const group of ['apps', 'packages']) {
  for (const folder of readdirSync(join(root, group))) {
    const directory = join(root, group, folder);
    const file = join(directory, 'package.json');
    if (!existsSync(file)) continue;
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    packages.set(manifest.name, {
      directory,
      dependencies: new Set(
        Object.keys({
          ...manifest.dependencies,
          ...manifest.peerDependencies,
          ...manifest.devDependencies,
          ...manifest.optionalDependencies,
        }),
      ),
      entries: new Set(Object.keys(manifest.exports ?? {})),
    });
  }
}

export const workspaceImports: Rule.RuleModule = {
  create(context) {
    const file = context.filename;
    const owner = [...packages.values()].find(({ directory }) => file.startsWith(directory + sep));
    if (!owner) return {};
    const check = (node: Rule.Node) => {
      if (!('source' in node) || node.source?.type !== 'Literal') return;
      const path = node.source.value;
      if (typeof path !== 'string') return;
      if (path.startsWith('.')) {
        const target = relative(owner.directory, resolve(dirname(file), path));
        if (target === '..' || target.startsWith('..' + sep))
          context.report({
            node,
            message:
              'Use a declared package entry point instead of a relative import outside this package.',
          });
        return;
      }
      if (!path.startsWith('@origamix/')) return;
      const [, name, ...parts] = path.split('/');
      const dependency = '@origamix/' + name;
      const target = packages.get(dependency);
      if (target !== owner && !owner.dependencies.has(dependency))
        context.report({
          node,
          message: dependency + ' must be a direct dependency of this package.',
        });
      else if (target && !target.entries.has(parts.length ? './' + parts.join('/') : '.'))
        context.report({ node, message: path + ' is not a declared package export.' });
    };
    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
    };
  },
};
