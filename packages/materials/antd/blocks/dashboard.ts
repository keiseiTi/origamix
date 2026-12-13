import type { BlockDefinition } from '@origamix/shared';
import { contentSection, endpoint, flow, fn, request, shell, status } from './schema';

const load = request('get', 'return {};', {});
export const dashboard: BlockDefinition = {
  id: 'category-dashboard',
  title: '分类统计看板',
  description: '点击刷新读取 GET 接口，返回包含 label 和非负 value 的数组。',
  parameters: endpoint(['refresh'], 'n1'),
  schema: shell(
    {
      root: contentSection('分类统计看板'),
      chart: { type: 'chart', props: { title: '分类统计', mode: 'bar', items: [] } },
      refresh: { type: 'button', props: { text: '刷新统计', type: 'primary' } },
      status: { type: 'text', props: { text: '点击刷新统计加载数据' } },
    },
    { root: ['chart', 'refresh', 'status'] },
    {
      refresh: flow([
        {
          ...load,
          props: {
            ...load.props,
            apiContract: { name: '分类统计', response: 'array', required: ['label', 'value'] },
          },
        },
        {
          type: 'setElementProps',
          props: {
            setters: [
              {
                elementId: 'chart',
                propName: 'items',
                value: fn('return response.ok ? response.data : [];', { response: 'result.n1' }),
              },
            ],
          },
        },
        status('n1'),
      ]),
    },
    [{ id: 'refresh', event: 'onClick', flowId: 'refresh' }],
  ),
};

export const workload: BlockDefinition = {
  id: 'workload-summary',
  title: '工单处理概览',
  description: '用环形图比较工单状态，列表展示重点任务。示例数据可直接替换。',
  parameters: [],
  schema: shell(
    {
      root: contentSection('工单处理概览'),
      chart: {
        type: 'chart',
        props: {
          title: '工单状态',
          mode: 'share',
          unit: '件',
          items: [
            { label: '已完成', value: 18 },
            { label: '待处理', value: 2 },
          ],
        },
      },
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
    { root: ['chart', 'list'] },
    {},
    [],
  ),
};
