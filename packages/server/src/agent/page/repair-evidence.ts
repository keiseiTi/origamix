import type {
  CreateAgentRunRequest,
  OrigamixPageSchema,
  RuntimeRepairEvidence,
} from '@origamix/shared';
import { conflict } from '../../errors';
export const validateRepairEvidence = (
  request: CreateAgentRunRequest,
  current: { workingHash?: string; schema?: OrigamixPageSchema },
): RuntimeRepairEvidence | undefined => {
  const evidenceBlocks = request.content.blocks.filter((block) => block.type === 'runtime_repair');
  const evidence = evidenceBlocks[0];
  if (evidence) {
    const schema = current.schema;
    const flow =
      schema && Object.hasOwn(schema.flows, evidence.flowId)
        ? schema.flows[evidence.flowId]
        : undefined;
    if (
      evidenceBlocks.length !== 1 ||
      evidence.workingHash !== current.workingHash ||
      !schema ||
      !Object.hasOwn(schema.elements, evidence.elementId) ||
      !schema.bindElements.some(
        (binding) => binding.id === evidence.elementId && binding.flowId === evidence.flowId,
      ) ||
      !flow ||
      !Object.hasOwn(flow.nodes, evidence.nodeId) ||
      !evidence.visited.every((id) => Object.hasOwn(flow.nodes, id)) ||
      (evidence.failure.code !== 'NODE_EXECUTION_ERROR' &&
        flow.nodes[evidence.nodeId]?.type !== 'interfaceRequest')
    ) {
      throw conflict('预览运行证据已过期或与当前页面流程不匹配，请刷新预览后重现。');
    }
  }
  return evidence;
};
