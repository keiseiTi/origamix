import assert from 'node:assert/strict';
import {
  instantiateBlock,
  resolveMaterial,
  type MaterialPackage,
  type ProjectManifest,
  type OrigamixPageSchema,
} from '@origamix/shared';
import { ContextAssembler } from '../../src/agent/context/context-assembler';
import { ProductDocsProvider } from '../../src/agent/context/product-docs-provider';
import { getManifestMaterials } from '../../src/projects/shared/project-materials';
import { DEFAULT_AGENT_RUN_BUDGET } from '../../src/agent/model/run-budget';

export const measureProject = async (
  initial: OrigamixPageSchema,
  manifest: ProjectManifest,
  item: MaterialPackage,
) => {
  const assembler = new ContextAssembler(
    { listRecentMessages: () => [] },
    new ProductDocsProvider(),
  );
  let schema = initial;
  let id = 0;
  const next = () => 'selector_' + ++id;
  const block = resolveMaterial(item);
  const materials = getManifestMaterials(manifest);
  const rows = [];
  for (let count = 0; count <= 8; count++) {
    if (count) {
      const result = instantiateBlock({
        schema,
        block,
        parentId: schema.layout.root,
        parameters: {},
        createId: next,
        createElementId: next,
      });
      schema = result.schema;
      if (item.kind === 'umd') {
        const serialized = JSON.stringify([schema, result.operations]);
        assert.ok(!serialized.includes('"bundle"'));
        assert.ok(!serialized.includes(JSON.stringify(item.source)));
        if (item.tsx) assert.ok(!serialized.includes(JSON.stringify(item.tsx)));
      }
    }
    if (![0, 1, 4, 8].includes(count)) continue;
    const working = {
      schema,
      workingVersion: 1,
      workingHash: 'hash',
      savedSchemaHash: 'hash',
      baselineHash: 'hash',
      revisionId: 'revision_fixture',
    };
    const context = await assembler.assemble({
      snapshot: { manifest, materials, working },
      currentRequest: '调整患者选择器布局',
      conversationId: 'conversation_fixture',
      beforeSequence: 1,
    });
    const input = JSON.stringify(context);
    if (item.kind === 'umd') {
      assert.ok(!input.includes(JSON.stringify(item.source).slice(1, 65)));
      if (item.tsx) assert.ok(!input.includes(JSON.stringify(item.tsx).slice(1, 65)));
    }
    const schemaBytes = Buffer.byteLength(JSON.stringify(schema));
    assert.ok(schemaBytes <= DEFAULT_AGENT_RUN_BUDGET.maxSchemaBytes);
    if (count) assert.equal(schema.imports?.length, 1);
    rows.push({
      count,
      schemaBytes,
      contextBytes: Buffer.byteLength(input),
      overBudget: schemaBytes > DEFAULT_AGENT_RUN_BUDGET.maxSchemaBytes,
    });
  }
  console.table(rows);
};
