import { expect, it } from 'vitest';
import { describePage, groupPages, type Step } from '@/features/project-agent/project-run-view';

it('keeps creation and generation together before and after a page receipt, but isolates deletion', () => {
  const create: Step = {
    stepId: 'create',
    kind: 'create_page',
    status: 'pending',
    dependsOn: [],
    action: { kind: 'create_page', stepId: 'create', page: { name: '订单', slug: 'orders' } },
  };
  const generate: Step = {
    stepId: 'generate',
    kind: 'run_page_agent',
    status: 'pending',
    dependsOn: ['create'],
    action: {
      kind: 'run_page_agent',
      stepId: 'generate',
      target: { createdBy: 'create' },
      instruction: '生成订单列表',
      acceptance: [],
    },
  };
  expect(groupPages([create, generate])).toEqual([[create, generate]]);
  const created: Step = { ...create, status: 'completed', receipt: { pageId: 'page_orders' } };
  const failed: Step = { ...generate, status: 'failed' };
  const remove: Step = {
    stepId: 'remove',
    kind: 'delete_page',
    status: 'pending',
    dependsOn: [],
    receipt: { pageId: 'page_orders' },
  };
  const groups = groupPages([created, failed, remove]);
  expect(groups).toEqual([[created, failed], [remove]]);
  expect(describePage(groups[0]!, [])).toMatchObject({
    pageId: 'page_orders',
    name: '订单',
    summary: '部分完成',
  });
});
