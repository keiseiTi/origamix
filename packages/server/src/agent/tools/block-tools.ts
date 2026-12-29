import { Type } from '@sinclair/typebox';
import type { AgentEngineTool } from '../model/agent-engine';
import type { ReadContext } from './read-context';
import { assertInput, strictObject } from './tool-input';
import { instantiateBlock, type BlockDefinition } from '@origamix/shared';
import { nanoid } from 'nanoid';
import { invalid } from '../../errors';
import type { AgentElementIds } from './element-ids';

const allocationInput = strictObject({
  materialTypes: Type.Array(Type.String({ minLength: 1, maxLength: 80 }), {
    minItems: 1,
    maxItems: 200,
  }),
});
const blockInput = strictObject({
  blockId: Type.Optional(Type.String()),
  parentId: Type.Optional(Type.String()),
  parameters: Type.Optional(Type.Record(Type.String(), Type.String())),
});

export const createBlockTools = ({ load }: ReadContext, elementIds: AgentElementIds) => {
  const allocate: AgentEngineTool = {
    name: 'allocate_element_ids',
    description:
      '为新增物料批量生成元素 ID。按计划的新增顺序提供准确 materialTypes，可重复类型。将同序返回的 elementIds 原样用于新增操作以及父子关系、事件和流程引用。',
    parameters: allocationInput,
    execute: async (raw, signal) => {
      const { materialTypes } = assertInput(allocationInput, raw);
      const current = await load(signal);
      if (materialTypes.some((type) => !current.byType.has(type)))
        throw invalid('物料类型不存在于当前 Material Set');
      return {
        elementIds: materialTypes.map((type) =>
          elementIds.allocate(type, (id) => Object.hasOwn(current.schema.elements, id)),
        ),
      };
    },
  };
  const prepare: AgentEngineTool = {
    name: 'prepare_block',
    description:
      '列出组合模块及其用途和参数，或将选定模块展开为普通 operations。只准备、不写入。只给 blockId 和可选 parameters 可查动态字段。可调整返回的 insertSubtree 属性，再合并到 complete_page_run。',
    parameters: blockInput,
    execute: async (raw, signal) => {
      const input = assertInput(blockInput, raw);
      const current = await load(signal);
      const blocks: readonly BlockDefinition[] = current.materials.blocks;
      if (!input.blockId)
        return [
          ...current.materials.describeBlocks(),
          ...blocks.map((block) => ({
            id: block.id,
            title: block.title,
            description: block.description,
            parameters: block.parameters.map((parameter) => ({
              name: parameter.name,
              label: parameter.label,
            })),
          })),
        ];
      const parameters = input.parameters ?? {};
      if (!input.parentId)
        return (
          current.materials.describeBlocks(parameters).find((item) => item.id === input.blockId) ??
          blocks.find((item) => item.id === input.blockId)?.parameters ??
          []
        );
      let block = blocks.find((item) => item.id === input.blockId);
      if (!block) {
        try {
          const auth = current.manifest.application?.auth;
          block = current.materials.prepareBlock(input.blockId, {
            auth: auth?.mode ?? 'token',
            ...parameters,
          });
        } catch (reason) {
          throw invalid(reason instanceof Error ? reason.message : '组合模块配置无效');
        }
      }
      if (!block) throw invalid('模块或目标容器无效');
      const result = instantiateBlock({
        block,
        schema: current.schema,
        parentId: input.parentId,
        parameters: input.parameters ?? {},
        createId: () => `element-${nanoid()}`,
        createElementId: elementIds.allocate,
      });
      return {
        rootId: result.rootId,
        operations: result.operations,
        workingVersion: current.workingVersion,
      };
    },
  };
  return { allocate, prepare };
};
