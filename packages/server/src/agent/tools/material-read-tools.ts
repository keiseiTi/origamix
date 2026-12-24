import { Type } from '@sinclair/typebox';
import type { AgentEngineTool } from '../model/agent-engine';
import { assertInput, strictObject, type ReadContext } from './read-context';
import { getFlowNodeManifest, FLOW_NODE_MANIFEST_VERSION } from '@origamix/shared';
import { invalid, notFound } from '../../errors';
import { exactReadPagination, exactReadResult } from './logic-tools';
import { boundedResult } from './read-result';

const SearchMaterialsInputSchema = strictObject({
  query: Type.String({ minLength: 1, maxLength: 80 }),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 8 })),
});
const MaterialManifestInputSchema = strictObject({
  type: Type.String({ minLength: 1, maxLength: 80 }),
  ...exactReadPagination,
});
const CapabilityManifestsInputSchema = strictObject({
  materials: Type.Optional(
    Type.Array(Type.String({ minLength: 1, maxLength: 80 }), { maxItems: 8, uniqueItems: true }),
  ),
  flowNodes: Type.Optional(
    Type.Array(Type.String({ minLength: 1, maxLength: 80 }), { maxItems: 8, uniqueItems: true }),
  ),
  ...exactReadPagination,
});

export const createMaterialReadTools = ({ load, cached }: ReadContext) => {
  const capabilities: AgentEngineTool = {
    name: 'get_capability_manifests',
    description:
      '优先批量读取本次需要的组件 materials 和逻辑节点 flowNodes 的完整定义；纯展示请求不读取逻辑节点。每类最多 8 个准确 type，不省略属性/事件/方法。complete=false 时以同一组 types 按 nextOffset 连续读取并拼接 json，直到 null；不要使用未读完的定义。单个类型可用原精确读取工具。',
    parameters: CapabilityManifestsInputSchema,
    execute: async (raw, signal) => {
      const input = assertInput(CapabilityManifestsInputSchema, raw);
      if (!input.materials?.length && !input.flowNodes?.length)
        throw invalid('至少指定一个组件或逻辑节点类型');
      const current = await load(signal);
      const materialManifest = current.materials.manifest;
      const manifests = (input.materials ?? []).map((type) => {
        const manifest = current.byType.get(type);
        if (!manifest) throw notFound('物料类型不存在于当前 Material Set');
        return manifest;
      });
      const nodes = (input.flowNodes ?? []).map((type) => {
        const manifest = getFlowNodeManifest(type);
        if (!manifest) throw notFound('逻辑节点类型不存在');
        return manifest;
      });
      return cached(
        'capabilities:' +
          JSON.stringify([input.materials, input.flowNodes, input.offset, input.maxChars]),
        async () =>
          exactReadResult(
            {
              materialSet: materialManifest.materialSet,
              materials: manifests,
              flowNodeFormatVersion: FLOW_NODE_MANIFEST_VERSION,
              flowNodes: nodes,
            },
            current.workingVersion,
            { ...input, maxChars: input.maxChars ?? 24_000 },
          ),
      );
    },
  };
  const search: AgentEngineTool = {
    name: 'search_materials',
    description: '在当前项目的物料摘要中搜索类型、名称、说明或关键词。',
    parameters: SearchMaterialsInputSchema,
    execute: async (raw, signal) => {
      signal.throwIfAborted();
      const input = assertInput(SearchMaterialsInputSchema, raw);
      const { materials } = await load(signal);
      const query = input.query.trim().toLocaleLowerCase();
      if (!query) throw invalid('物料搜索词不能为空');
      const limit = input.limit ?? 5;
      return cached(`material-search:${query}:${limit}`, async () => {
        const matches = materials.agentCatalog
          .filter((material) =>
            [material.type, material.title, material.description, ...material.keywords]
              .join('\n')
              .toLocaleLowerCase()
              .includes(query),
          )
          .slice(0, limit);
        return boundedResult({ materialSet: materials.manifest.materialSet, query, matches });
      });
    },
  };
  const manifest: AgentEngineTool = {
    name: 'get_material_manifest',
    description:
      '按准确 type 读取当前项目的完整 Material Manifest（含 basicPage/datePicker 等大小写名称）。不省略参数、事件、方法。complete=false 时按 nextOffset 连续读取至 null，按 offset 拼接 json 后解析。',
    parameters: MaterialManifestInputSchema,
    execute: async (raw, signal) => {
      signal.throwIfAborted();
      const input = assertInput(MaterialManifestInputSchema, raw);
      const current = await load(signal);
      const materialManifest = current.materials.manifest;
      return cached(
        `material-manifest:${input.type}:${input.offset ?? 0}:${input.maxChars ?? 16000}`,
        async () => {
          const manifest = current.byType.get(input.type);
          if (!manifest) throw notFound('物料类型不存在于当前 Material Set');
          return exactReadResult(
            { materialSet: materialManifest.materialSet, manifest },
            current.workingVersion,
            input,
          );
        },
      );
    },
  };
  return { capabilities, search, manifest };
};
