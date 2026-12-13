import type { BlockDefinition } from '@origamix/shared';
import { dashboard, workload } from './blocks/dashboard';
import { formBlocks } from './blocks/forms';
import { listSections, managementBlocks, searchTableBlock } from './blocks/lists';
import { loginBlock } from './blocks/login';
import { contentSection, shell } from './blocks/schema';

export const antdBlocks: readonly BlockDefinition[] = [
  loginBlock,
  searchTableBlock,
  ...managementBlocks,
  ...formBlocks,
  {
    id: 'basic-list',
    title: '基础列表',
    description: '逐条展示记录的内容区，可配置标题、摘要、状态和操作，按需接入筛选。',
    parameters: [],
    schema: shell(
      {
        root: contentSection('基础列表'),
        list: { type: 'list', props: { items: [], emptyText: '暂无记录' } },
      },
      { root: ['list'] },
      {},
      [],
    ),
  },
  ...listSections,
  dashboard,
  workload,
];
