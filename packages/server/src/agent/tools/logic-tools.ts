import { Type } from '@sinclair/typebox';
import { assertInput, strictObject } from './tool-input';
import { exactReadPagination, exactReadResult } from './read-result';
import {
  FLOW_NODE_MANIFEST_VERSION,
  getFlowNodeManifest,
  type OrigamixPageSchema,
  type MaterialManifestCatalog,
} from '@origamix/shared';
import { invalid, notFound } from '../../errors';
import type { AgentEngineTool } from '../model/agent-engine';

const ManifestInput = strictObject({
  type: Type.String({ minLength: 1, maxLength: 80 }),
  ...exactReadPagination,
});
const FlowInput = strictObject({
  flowId: Type.Optional(Type.String({ minLength: 1 })),
  elementId: Type.Optional(Type.String({ pattern: '^[A-Za-z][A-Za-z0-9_-]*$' })),
  event: Type.Optional(Type.String({ minLength: 1 })),
  ...exactReadPagination,
});
const ContextInput = strictObject(exactReadPagination);

interface LogicSnapshot {
  schema: OrigamixPageSchema;
  workingVersion: number;
  revisionId: string | null;
  materials: MaterialManifestCatalog;
}

export const createLogicReadTools = (
  load: (signal: AbortSignal) => Promise<LogicSnapshot>,
): AgentEngineTool[] => [
  {
    name: 'get_flow_node_manifest',
    description:
      '读取 Shared 中准确节点 type 的完整参数、返回值和连接约束。defaultProps 是可未完成的编辑草稿，不是可执行示例。结果 complete=false 时，按 nextOffset 读取至 null，按 offset 拼接 json 后解析，禁止依据不完整参数生成流程。',
    parameters: ManifestInput,
    execute: async (raw, signal) => {
      const input = assertInput(ManifestInput, raw, '逻辑只读工具参数无效');
      const { workingVersion } = await load(signal);
      const manifest = getFlowNodeManifest(input.type);
      if (!manifest) throw notFound('逻辑节点类型不存在');
      return exactReadResult(
        { formatVersion: FLOW_NODE_MANIFEST_VERSION, manifest },
        workingVersion,
        input,
      );
    },
  },
  {
    name: 'get_event_flow',
    description:
      '按 flowId 或 elementId+event（二选一）精确读取 Run 起始 Working 中的完整流程及所有引用它的事件绑定。无绑定时 flow 为 null。修改已有流程前必须完整读取；结果 complete=false 时连续读取 nextOffset 至 null，按 offset 拼接 json 后解析。共享流程只改一个事件时应复制为新 flowId 并局部重新绑定。',
    parameters: FlowInput,
    execute: async (raw, signal) => {
      const input = assertInput(FlowInput, raw, '逻辑只读工具参数无效');
      if (
        input.flowId
          ? input.elementId !== undefined || input.event !== undefined
          : !input.elementId || !input.event
      )
        throw invalid('必须且只能指定 flowId 或 elementId + event');
      const { schema, workingVersion, materials } = await load(signal);
      let flowId = input.flowId;
      if (input.elementId) {
        if (!Object.hasOwn(schema.elements, input.elementId))
          throw notFound('元素不存在或不属于当前页面');
        const material = materials.materials.find(
          (item) => item.type === schema.elements[input.elementId!]!.type,
        );
        if (!material?.context.events.some((entry) => entry.name === input.event))
          throw invalid('事件未由目标物料声明');
        flowId = schema.bindElements.find(
          (binding) => binding.id === input.elementId && binding.event === input.event,
        )?.flowId;
      }
      if (flowId && !Object.hasOwn(schema.flows, flowId))
        throw notFound('流程不存在或不属于当前页面');
      return exactReadResult(
        {
          flowId: flowId ?? null,
          flow: flowId ? schema.flows[flowId] : null,
          bindings: flowId
            ? schema.bindElements.filter((binding) => binding.flowId === flowId)
            : [],
        },
        workingVersion,
        input,
      );
    },
  },
  {
    name: 'get_page_logic_context',
    description:
      '精确读取当前 Run 页面的全部事件绑定、流程摘要及全局变量声明。修改绑定或变量前核实已有内容。结果 complete=false 时按 nextOffset 读取至 null，按 offset 拼接 json 后解析；截断摘要不能当作完整页面事实。',
    parameters: ContextInput,
    execute: async (raw, signal) => {
      const input = assertInput(ContextInput, raw, '逻辑只读工具参数无效');
      const { schema, workingVersion } = await load(signal);
      return exactReadResult(
        {
          bindings: schema.bindElements,
          globalVariables: schema.context.globalVariables,
          flows: Object.entries(schema.flows).map(([flowId, flow]) => ({
            flowId,
            startId: flow.startId,
            nodeCount: Object.keys(flow.nodes).length,
          })),
        },
        workingVersion,
        input,
      );
    },
  },
];
