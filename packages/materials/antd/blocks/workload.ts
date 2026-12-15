import type { BlockDefinition } from '@origamix/shared';
import { contentSection, shell } from './schema';

export const workload: BlockDefinition = {
  id: 'workload-summary',
  title: '工单处理概览',
  description: '用进度条展示工单完成率，列表展示重点任务。示例数据可直接替换。',
  parameters: [],
  schema: shell(
    {
      root: contentSection('工单处理概览'),
      progressLabel: { type: 'text', props: { text: '工单完成率' } },
      progress: { type: 'progress', props: { percent: 90, type: 'line', showInfo: true } },
      list: {
        type: 'list',
        props: {
          items: [
            { id: 'a', title: '核对订单信息', status: '待处理' },
            { id: 'b', title: '更新配送地址', status: '待处理' },
          ],
        },
      },
    },
    { root: ['progressLabel', 'progress', 'list'] },
    {},
    [],
  ),
};
