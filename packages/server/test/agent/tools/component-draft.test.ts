import { it, expect, vi } from 'vitest';
import { Type } from '@sinclair/typebox';
import { createComponentDraftTool } from '@/agent/tools/component-draft';
import { materialPayloads } from '@/agent/tools/material-payload';
import { createDefaultAgentToolEntries } from '@/agent/tools/registry';
const scope = {
  projectId: 'project_a',
  pageId: 'page_a',
  runId: 'run_a',
  conversationId: 'conv_a',
  baseWorkingVersion: 2,
};
const signal = new AbortController().signal;
it('scopes drafts to one Run and never returns source to the page model', async () => {
  const generate = vi.fn(async () => ({
    id: 'id',
    name: 'card',
    version: '1.0.0',
    source: 'private',
  }));
  const tool = createComponentDraftTool(generate, scope);
  expect(createDefaultAgentToolEntries([tool])[0]?.policy.scope).toBe('page_write');
  await expect(tool.execute({ description: 'card', projectId: 'other' }, signal)).rejects.toThrow();
  await expect(tool.execute({ description: 'card' }, AbortSignal.abort())).rejects.toThrow();
  const args = { description: 'card' };
  const result = await Promise.all([tool.execute(args, signal), tool.execute(args, signal)]);
  expect(generate).toHaveBeenCalledExactlyOnceWith(scope, 'card', signal);
  expect(JSON.stringify(result)).not.toContain('private');
  await expect(tool.execute({ description: 'other' }, signal)).rejects.toThrow();
});
it('restores opaque material bytes only for this Run and allocated subtree', async () => {
  const wrap = materialPayloads();
  const element = {
    type: 'umd',
    props: { bundle: 'private', css: 'style', materialName: 'chart', materialVersion: '1.0.0' },
  };
  const tool = {
    parameters: Type.Object({}),
    description: '',
    execute: async () => ({
      operations: [{ operation: 'insertSubtree', elements: { one: element } }],
    }),
  };
  const result = await wrap({ ...tool, name: 'prepare_block' }).execute({}, signal);
  expect(JSON.stringify(result)).not.toContain('private');
  for (const name of ['apply_page_operations', 'validate_page_operations', 'complete_page_run']) {
    const restored = wrap({ ...tool, name }).resolveInput!(result);
    expect(restored).toEqual(await tool.execute());
    expect(materialPayloads()({ ...tool, name }).resolveInput!(result)).toEqual(result);
  }
});
