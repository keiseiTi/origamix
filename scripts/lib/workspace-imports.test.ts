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
