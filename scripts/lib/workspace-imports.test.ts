import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ESLint } from 'eslint';

// Exercise the repository config against an existing App path so aliases and globs
// match the same files as the package lint command.
test('production imports use declared workspace packages and public entry points', async () => {
  const eslint = new ESLint();
  const [result] = await eslint.lintText(
    [
      "import type { MaterialList } from '@origamix/shared';",
      'export type { MaterialList };',
      "export * from '@origamix/materials/antd/manifest';",
      "export * from '@origamix/shared/src/index';",
      "export * from '../../../shared/src/index';",
      "void import('@origamix/undeclared');",
    ].join('\n'),
    { filePath: 'packages/app/src/services/material-center.ts' },
  );
  const violations = result!.messages.filter(({ ruleId }) => ruleId === 'workspace/imports');
  assert.deepEqual(
    violations.map(({ line }) => line),
    [4, 5, 6],
  );
});
test('API compilation stays private to App and Server, including emitted declarations', () => {
  const manifest = (name: string) =>
    JSON.parse(readFileSync('packages/' + name + '/package.json', 'utf8'));
  const compiler = manifest('api-core');
  assert.equal(compiler.private, true);
  assert.deepEqual(
    Object.keys(compiler.dependencies).filter((key) => key.startsWith('@origamix/')),
    ['@origamix/shared'],
  );
  for (const name of ['app', 'server']) {
    assert.equal(manifest(name).dependencies['@origamix/api-core'], 'workspace:*');
  }
  for (const name of ['shared', 'editor', 'runtime', 'template', 'materials', 'ui']) {
    const forbidden = name === 'shared' ? /@origamix\// : /@origamix\/api-core/;
    const pkg = manifest(name);
    for (const group of [
      'dependencies',
      'peerDependencies',
      'devDependencies',
      'optionalDependencies',
    ])
      assert.doesNotMatch(JSON.stringify(pkg[group] ?? {}), forbidden, name);
  }
  for (const name of ['shared', 'runtime', 'materials']) {
    const dir = 'packages/' + name + '/dist';
    for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
      if (/\.d\.[cm]?ts$/.test(file))
        assert.doesNotMatch(readFileSync(dir + '/' + file, 'utf8'), /@origamix\/api-core/, file);
    }
  }
});
