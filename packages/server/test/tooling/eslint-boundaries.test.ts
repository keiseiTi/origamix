import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { serverBoundaries } from '../../scripts/eslint-boundaries.ts';

const serverRoot = fileURLToPath(new URL('../../', import.meta.url));
const lint = (file: string, code: string) =>
  new Linter().verify(
    code,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { architecture: { rules: { boundaries: serverBoundaries } } },
        rules: { 'architecture/boundaries': 'error' },
      },
    ],
    { filename: `${serverRoot}${file.startsWith('test/') ? '' : 'src/'}${file}` },
  );

for (const [file, code] of [
  ['agent/project/new-repository.ts', 'db.execute(statement)'],
  ['projects/web/new-repository.ts', 'connection.query(statement)'],
  ['agent/project/new-repository.ts', 'db.all(sql`SELECT * FROM projects`)'],
  ['schema/new-store.ts', "connection.prepare('DELETE FROM pages')"],
  ['http/new-route.ts', "import { saveApi } from '../projects/desktop/api-document';"],
  ['http/new-route.ts', "import { writeFile } from 'node:fs/promises';"],
  ['http/new-route.ts', "const fs = import('node:fs');"],
  ['http/new-route.ts', "import { createPool } from 'mysql2/promise';"],
  ['http/new-route.ts', "export * from '../schema/target-schema-store';"],
  ['http/new-route.ts', "export * from '@/schema/target-schema-store';"],
  ['http/new-route.ts', "import { writer } from '../schema/../infrastructure/atomic-file.ts';"],
  [
    'http/new-route.ts',
    "import { ProjectSourceService } from '../projects/desktop/project-source';",
  ],
  [
    'agent/tools/new-tool.ts',
    "import { WorkingSchemaStore } from '../../schema/working-schema-store';",
  ],
  ['agent/tools/new-tool.ts', "const db = import('node:sqlite');"],
  ['agent/tools/new-tool.ts', "import { createRequire } from 'node:module';"],
  ['schema/new-service.ts', "import { RevisionCommit } from './revision-commit';"],
  ['schema/new-service.ts', "import { helper } from '../http/helper';"],
  [
    'schema/new-service.ts',
    "export { FakeAgentEngine } from '../../test/fixtures/fake-agent-engine';",
  ],
  ['server.ts', "export * from './agent/model/agent-engine';"],
  ['server.ts', "export { startServer } from './other';"],
  ['server.ts', 'export default {};'],
  ['agent/new-service.ts', "import { evaluate } from '../evaluation/evaluation-harness';"],
  ['agent/new-service.ts', "import materials from '@origamix/materials/antd';"],
  ['agent/new-service.ts', "import { manifest } from '@origamix/materials/manifest';"],
  ['agent/new-service.ts', "import materials from '@origamix/materials/antd/layout/runtime';"],
  ['agent/new-service.ts', "import { defineMaterial } from '@origamix/materials';"],
  ['agent/new-service.ts', "import type { Component } from 'react';"],
  ['agent/new-service.ts', "import { host } from '@origamix/desktop/main';"],
  ['agent/new-service.ts', "import { host } from '../../../app/dev-server';"],
  ['agent/new-service.ts', "import { host } from '@origamix/server/runtime';"],
  ['agent/new-service.ts', "import { host } from '@origamix/server/web-runtime';"],
  [
    'hosts/web/web-model-settings.ts',
    "import { writeFileAtomically } from '../../infrastructure/atomic-file';",
  ],
  ['agent/new-service.ts', 'const module = import(name);'],
  ['database/new.ts', "import { ProjectService } from '../projects/desktop/project-service';"],
  ['infrastructure/new.ts', "import { getWorkingSchemaState } from '../schema/schema-service';"],
]) {
  test(`rejects ${file}: ${code}`, () => {
    const messages = lint(file, code);
    assert.ok(
      messages.some((message) => message.ruleId === 'architecture/boundaries'),
      JSON.stringify(messages),
    );
    assert.ok(!messages.some((message) => message.fatal), JSON.stringify(messages));
  });
}

for (const [file, code] of [
  [
    'http/types.ts',
    "import type { ProjectRepository } from '../projects/desktop/project-repository';",
  ],
  ['http/schema-routes.ts', "import { commitSchema } from '../schema/schema-service';"],
  [
    'agent/tools/complete-page-run.ts',
    "import { applyWorkingSchemaOperations } from '../../schema/schema-service';",
  ],
  [
    'agent/tools/read-only-tools.ts',
    "import { manifest } from '@origamix/materials/antd/manifest';",
  ],
  [
    'projects/shared/project-materials.ts',
    "import { validate } from '@origamix/materials/antd/validation';",
  ],
  ['schema/schema-service.ts', "import { RevisionCommit } from './revision-commit';"],
  ['schema/schema-service.ts', "import { WorkingSchemaStore } from './working-schema-store';"],
  ['schema/project-apply-service.ts', "import { TargetSchemaStore } from './target-schema-store';"],
  [
    'schema/working-schema-store.ts',
    "import { writeJsonAtomically } from '../infrastructure/atomic-file';",
  ],
  [
    'projects/desktop/project-source.ts',
    "import { writeFileAtomically } from '../../infrastructure/atomic-file';",
  ],
  [
    'agent/project/new-repository.ts',
    'db.select({total:sql`coalesce(sum(amount),0)`}).from(items)',
  ],
  ['agent/project/new-repository.ts', "const label = 'Update failed'; /id/.exec(label);"],
  ['agent/project/new-repository.ts', 'db.select().from(items).prepare().execute()'],
  ['database/initialize.ts', "connection.prepare('SELECT name FROM sqlite_master')"],
  ['server.ts', 'export const startServer = async () => {};'],
  ['tooling.ts', "export * from './evaluation/evaluation-harness';"],
  ['http/agent-flow.test.ts', "import { writeFile } from 'node:fs/promises';"],
  ['test/fixtures/example.ts', "import { FakeAgentEngine } from './fake-agent-engine';"],
]) {
  test(`allows ${file}: ${code}`, () => assert.deepEqual(lint(file, code), []));
}

test('the repository configuration enables the Server boundary rule', async () => {
  const eslint = new ESLint({ cwd: fileURLToPath(new URL('../../../../', import.meta.url)) });
  const config = await eslint.calculateConfigForFile(`${serverRoot}src/http/schema-routes.ts`);
  assert.equal(config.rules['architecture/server-boundaries'][0], 2);
});
