import { resolveMaterial, instantiateBlock } from '@origamix/shared';
import { createInitialPageSchema } from '@/projects/shared/page-creation';
import { it, expect, vi } from 'vitest';
import { createComponentDraftTool } from '@/agent/tools/component-draft';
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
it('keeps package bytes out of prepared operations across Runs', () => {
  const block = resolveMaterial({
    kind: 'umd',
    name: 'chart',
    version: '1.0.0',
    title: '图表',
    description: '',
    settings: '{}',
    source: 'private',
    css: 'private',
  });
  const schema = createInitialPageSchema();
  const { operations } = instantiateBlock({
    schema,
    block,
    parentId: schema.layout.root,
    createId: () => 'id',
    createElementId: () => 'element_chart',
    parameters: {},
  });
  expect(JSON.stringify(operations)).not.toContain('private');
  expect(JSON.stringify(operations)).toContain('materialVersion');
});

it('keeps the request available on provider failure but respects cancellation', async () => {
  const pause = vi.fn(async () => ({ status: 'waiting' }));
  const tool = createComponentDraftTool(
    async () => {
      throw Error('provider unavailable');
    },
    scope,
    pause,
  );
  await expect(tool.execute({ description: '选择器' }, signal)).resolves.toEqual({
    status: 'waiting',
  });
  expect(pause).toHaveBeenCalledExactlyOnceWith('选择器', undefined, signal);
  const controller = new AbortController();
  const cancelled = createComponentDraftTool(
    async () => {
      controller.abort();
      throw Error('cancelled');
    },
    scope,
    pause,
  );
  await expect(cancelled.execute({ description: '选择器' }, controller.signal)).rejects.toThrow();
  expect(pause).toHaveBeenCalledTimes(1);
});
